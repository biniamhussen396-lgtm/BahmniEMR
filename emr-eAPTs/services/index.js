const fs = require('fs');
const path = require('path');
const winston = require('winston');
const emr = require('../modules/emr');
const eapts = require('../modules/eapts');
const mapping = require('../modules/mapping');
const logger = require('../modules/logger');
const daguClient = require('../modules/daguClient');
const mappingSync = require('../services/mappingSync');
const syncLogger = require('../modules/syncLogger');
const { checkOrdersExist, updatePatientBillingInfo } = require('../modules/daguDb');
const { getPatientPaymentType } = require('../modules/emr');

const LEDGER_FILE = require('../modules/envFile').file('sent-prescriptions.json');
const MAX_LEDGER = 150;
let batchSyncInProgress = false;
// A prescription Dagu rejected (or that was held) is not re-sent automatically before this delay
const RETRY_AFTER_MS = (Number(process.env.EAPTS_RETRY_AFTER_MIN) || 30) * 60 * 1000;

function recentlyFailed(encounterUuid) {
  const now = Date.now();
  return loadLedger().some(x =>
    x.encounterUuid === encounterUuid &&
    (x.status === 'failed' || x.status === 'held') &&
    x.sentAt && now - new Date(x.sentAt).getTime() < RETRY_AFTER_MS
  );
}
let mappingsBootstrapped = false;

function loadLedger() {
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const data = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8'));
      if (Array.isArray(data)) return data;
    }
  } catch (e) {}
  return [];
}

function saveLedger(list) {
  try {
    fs.writeFileSync(LEDGER_FILE, JSON.stringify(list.slice(0, MAX_LEDGER), null, 2));
  } catch (e) {}
}

function recordLedgerEntry(entry) {
  const list = loadLedger();
  const idx = list.findIndex(x => x.encounterUuid === entry.encounterUuid && x.orderNumbersKey === entry.orderNumbersKey);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...entry };
  } else {
    list.unshift(entry);
  }
  saveLedger(list);
}

function getDaguPrescriptionUrl() {
  const cfg = daguClient.getConfig();
  const base = (cfg.apiUrl || process.env.DaguApiUrl || '').replace(/\/+$/, '');
  if (base) return `${base}/api/Patient/EMRPrescription`;
  return process.env.EaptsURL || 'http://host.docker.internal:5133/api/Patient/EMRPrescription';
}

async function ensureDaguMappingsSeeded() {
  if (mappingsBootstrapped) return;
  try {
    await mappingSync.syncMappingsToDagu(false);
    mappingsBootstrapped = true;
  } catch (e) {
    winston.warn('Initial mapping sync deferred: ' + e.message);
  }
}

function stripMeta(payload) {
  const clean = { ...payload };
  delete clean._meta;
  return clean;
}

async function postOnePrescription(mappedItem, force = false) {
  const meta = mappedItem._meta || {};
  const cleanPayload = stripMeta(mappedItem);
  const eaptsUrl = getDaguPrescriptionUrl();
  const orderNums = (cleanPayload.prescriptionDetails || []).map(d => String(d.orderNumber));
  const orderNumbersKey = orderNums.join(',');

  if (orderNums.length === 0) {
    return {
      encounterUuid: cleanPayload.rowGuid,
      orderNumbers: orderNums,
      success: false,
      skipped: true,
      error: 'No valid drug orders with Dagu item UUID in encounter'
    };
  }

  // Payload could not be made safe for Dagu (e.g. a mapping key could not be resolved): hold it
  if (meta.holdReason) {
    recordLedgerEntry({
      encounterUuid: cleanPayload.rowGuid,
      orderNumbersKey,
      orderNumbers: orderNums,
      patientName: meta.patientName || '',
      cardNumber: meta.cardNumber || (cleanPayload.patient && cleanPayload.patient.cardNumber) || '',
      drugNames: meta.drugNames || [],
      institutionId: cleanPayload.institutionId,
      dispensingUnit: meta.dispensingUnitName,
      status: 'held',
      sentAt: new Date().toISOString(),
      error: meta.holdReason
    });
    return {
      encounterUuid: cleanPayload.rowGuid,
      orderNumbers: orderNums,
      institutionId: cleanPayload.institutionId,
      dispensingUnit: meta.dispensingUnitName,
      success: false,
      held: true,
      error: meta.holdReason
    };
  }

  // Idempotency guard via local ledger + Dagu DB (if reachable)
  if (!force) {
    const ledger = loadLedger();
    const alreadySent = ledger.find(x =>
      x.encounterUuid === cleanPayload.rowGuid &&
      x.orderNumbersKey === orderNumbersKey &&
      x.status === 'sent'
    );
    if (alreadySent) {
      return {
        encounterUuid: cleanPayload.rowGuid,
        orderNumbers: orderNums,
        institutionId: cleanPayload.institutionId,
        dispensingUnit: meta.dispensingUnitName,
        prescriptionId: alreadySent.prescriptionId,
        success: true,
        skipped: true,
        message: 'Already sent to Dagu'
      };
    }

    const existingOrders = await checkOrdersExist(orderNums, cleanPayload.institutionId);
    if (existingOrders.length >= orderNums.length && existingOrders.length > 0) {
      return {
        encounterUuid: cleanPayload.rowGuid,
        orderNumbers: orderNums,
        institutionId: cleanPayload.institutionId,
        dispensingUnit: meta.dispensingUnitName,
        success: true,
        skipped: true,
        message: 'Already active in Dagu'
      };
    }
  }

  try {
    let eaptsResponse = await eapts.post(eaptsUrl, cleanPayload);

    // No automatic re-push/retry here: blanket re-pushing created duplicate mapping rows
    // in Dagu. A rejected prescription waits RETRY_AFTER_MS before the next attempt.
    if (eaptsResponse.statusCode === 500) {
      winston.warn('Dagu returned 500 on EMRPrescription for ' + cleanPayload.rowGuid + ' (will retry after ' + Math.round(RETRY_AFTER_MS / 60000) + ' min)');
      try {
        const b = eaptsResponse.body;
        const txt = (typeof b === 'string' ? b : JSON.stringify(b || '')).replace(/\s+/g, ' ').slice(0, 1500);
        winston.warn('[dagu-500] ' + cleanPayload.rowGuid + ' response: ' + (txt || '(empty body)'));
      } catch (e) { /* ignore */ }
    }

    const respBody = typeof eaptsResponse.body === 'string'
      ? (() => { try { return JSON.parse(eaptsResponse.body); } catch (e) { return { raw: eaptsResponse.body }; } })()
      : eaptsResponse.body;

    if (eaptsResponse.statusCode === 200 && respBody && (respBody.result === undefined || respBody.result === 0)) {
      const prescriptionId = respBody.model && respBody.model.id;
      const patientId = respBody.model && respBody.model.patientId;
      const patientRowGuid = cleanPayload.patient && cleanPayload.patient.rowGuid;

      // Credit: Dagu links the sponsor only for plain "Credit", so the payment detail
      // (CBHI, Staff, ...) is set on this one patient right after the send. Approved by the
      // facility; turn off with EAPTS_SET_CREDIT_DETAIL=off in .env.
      if (patientId && meta.creditDetail && String(process.env.EAPTS_SET_CREDIT_DETAIL || 'on').toLowerCase() !== 'off') {
        try {
          const r = await require('../modules/daguKeys').pool.query(
            'UPDATE du.patient SET payment_type_id = $1 WHERE id = $2 AND payment_type_id = $3',
            [meta.creditDetail.id, patientId, meta.creditDetail.parentId]);
          winston.info('[payment-detail] patient ' + patientId + ' (card ' + (cleanPayload.patient && cleanPayload.patient.cardNumber) + '): Credit -> ' + meta.creditDetail.name + (r.rowCount ? '' : ' (no change)'));
        } catch (e) {
          winston.warn('[payment-detail] could not set ' + meta.creditDetail.name + ' on patient ' + patientId + ': ' + e.message);
        }
      }

      // Writing billing fields straight into Dagu's patient table is off by default (Dagu is not to be
      // modified outside its API). Set EAPTS_UPDATE_DAGU_BILLING=on in .env to re-enable.
      if (patientId && patientRowGuid && String(process.env.EAPTS_UPDATE_DAGU_BILLING || '').toLowerCase() === 'on') {
        try {
          const billingInfo = await getPatientPaymentType(patientRowGuid);
          const sponsorId = await require('../modules/daguDb').resolveSponsorId(billingInfo.creditCompanyUuid);
          await updatePatientBillingInfo(patientId, billingInfo.paymentTypeUuid, sponsorId, billingInfo.referenceNumber);
        } catch (updateErr) {
          winston.debug('Optional billing DB update skipped: ' + updateErr.message);
        }
      }

      recordLedgerEntry({
        encounterUuid: cleanPayload.rowGuid,
        orderNumbersKey,
        orderNumbers: orderNums,
        patientName: meta.patientName || `${cleanPayload.patient.firstName} ${cleanPayload.patient.lastName}`.trim(),
        cardNumber: meta.cardNumber || cleanPayload.patient.cardNumber,
        drugNames: meta.drugNames || [],
        institutionId: cleanPayload.institutionId,
        dispensingUnit: meta.dispensingUnitName,
        prescriptionId: prescriptionId || null,
        prescriptionStatus: (respBody.model && respBody.model.prescriptionStatus && respBody.model.prescriptionStatus.name) || 'Draft',
        status: 'sent',
        sentAt: new Date().toISOString(),
        error: null
      });
      syncLogger.addEvent(
        'prescription',
        'success',
        `Prescription #${orderNums.join(',')} for ${meta.cardNumber || cleanPayload.patient.cardNumber} sent to ${meta.dispensingUnitName} as Draft (Dagu ID: ${prescriptionId || 'OK'})`
      );
      return {
        encounterUuid: cleanPayload.rowGuid,
        orderNumbers: orderNums,
        institutionId: cleanPayload.institutionId,
        dispensingUnit: meta.dispensingUnitName,
        prescriptionId,
        success: true,
        status: 'Draft',
        message: respBody.message || 'Prescription created successfully'
      };
    }

    const errMsg = (respBody && (respBody.message || respBody.raw)) || `HTTP ${eaptsResponse.statusCode}`;
    recordLedgerEntry({
      encounterUuid: cleanPayload.rowGuid,
      orderNumbersKey,
      orderNumbers: orderNums,
      patientName: meta.patientName || `${cleanPayload.patient.firstName} ${cleanPayload.patient.lastName}`.trim(),
      cardNumber: meta.cardNumber || cleanPayload.patient.cardNumber,
      drugNames: meta.drugNames || [],
      institutionId: cleanPayload.institutionId,
      dispensingUnit: meta.dispensingUnitName,
      status: 'failed',
      sentAt: new Date().toISOString(),
      error: errMsg
    });
    syncLogger.addEvent('prescription', 'error', `Failed prescription #${orderNums.join(',')} -> ${errMsg}`);
    return {
      encounterUuid: cleanPayload.rowGuid,
      orderNumbers: orderNums,
      institutionId: cleanPayload.institutionId,
      dispensingUnit: meta.dispensingUnitName,
      success: false,
      error: errMsg
    };
  } catch (postError) {
    recordLedgerEntry({
      encounterUuid: cleanPayload.rowGuid,
      orderNumbersKey,
      orderNumbers: orderNums,
      patientName: meta.patientName || '',
      cardNumber: meta.cardNumber || '',
      drugNames: meta.drugNames || [],
      institutionId: cleanPayload.institutionId,
      dispensingUnit: meta.dispensingUnitName,
      status: 'failed',
      sentAt: new Date().toISOString(),
      error: postError.message
    });
    syncLogger.addEvent('prescription', 'error', `POST error for #${orderNums.join(',')}: ${postError.message}`);
    return {
      encounterUuid: cleanPayload.rowGuid,
      orderNumbers: orderNums,
      institutionId: cleanPayload.institutionId,
      dispensingUnit: meta.dispensingUnitName,
      success: false,
      error: postError.message
    };
  }
}

module.exports.eaptsService = async () => {
  if (batchSyncInProgress) {
    return { success: true, skipped: true, message: 'Prescription sync already in progress' };
  }
  if (String(process.env.EAPTS_PRESCRIPTION_SYNC || '').toLowerCase() === 'off') {
    return { success: true, skipped: true, message: 'Automatic prescription sync is paused (EAPTS_PRESCRIPTION_SYNC=off)' };
  }
  batchSyncInProgress = true;
  winston.info('eAPTs service triggered');

  try {
    await ensureDaguMappingsSeeded();
    const pn = await logger.readFile('../orderNumber.json');
    const prescNo = JSON.parse(pn);
    const lastOrderNumber = Number(prescNo.orderNumber) || 0;
    const url = process.env.API;
    const modifiedUrl = url + '&orderNumber=' + lastOrderNumber;

    const emrResponse = await emr.get(modifiedUrl);
    if (!emrResponse || !emrResponse.body) {
      return { success: true, synced: 0, failed: 0, message: 'No response from OpenMRS' };
    }

    const emrData = typeof emrResponse.body === 'string' ? JSON.parse(emrResponse.body) : emrResponse.body;
    const filteredData = {};
    let backedOff = 0;
    for (const row of emrData) {
      if (Number(row.orderNumber) > lastOrderNumber) {
        if (!filteredData[row.rowGuid] && recentlyFailed(row.rowGuid)) { backedOff++; continue; }
        if (!filteredData[row.rowGuid]) filteredData[row.rowGuid] = [];
        filteredData[row.rowGuid].push(row);
      }
    }
    if (backedOff) winston.info('eAPTs: ' + backedOff + ' order row(s) waiting for retry delay');

    if (Object.keys(filteredData).length === 0) {
      return { success: true, synced: 0, failed: 0, checkpoint: lastOrderNumber, message: 'No new orders since checkpoint ' + lastOrderNumber };
    }

    const mappingResponse = await mapping.mappingRequest(filteredData);
    const results = [];
    const succeededOrders = [];
    let allOk = true;

    for (const item of mappingResponse) {
      const r = await postOnePrescription(item, false);
      results.push(r);
      if (r.success) {
        for (const n of r.orderNumbers) succeededOrders.push(Number(n));
      } else {
        allOk = false;
      }
    }

    // Only advance checkpoint if ALL new prescriptions succeeded, or advance up to contiguous minimum failing - 1
    if (succeededOrders.length > 0 && allOk) {
      const max = Math.max(...succeededOrders);
      if (max > lastOrderNumber) {
        await logger.writeFile('../orderNumber.json', { orderNumber: max });
      }
    }

    return {
      success: allOk,
      synced: results.filter(r => r.success && !r.skipped).length,
      skipped: results.filter(r => r.skipped).length,
      failed: results.filter(r => !r.success).length,
      results
    };
  } catch (error) {
    winston.error('eaptsService failed: ' + error.message);
    return { success: false, error: error.message };
  } finally {
    batchSyncInProgress = false;
  }
};

module.exports.eaptsServiceSingle = async (encounterUuid, options = {}) => {
  winston.info(`eAPTs single/explicit send triggered: encounter=${encounterUuid || 'n/a'} orderNumber=${options.orderNumber || 'n/a'} DU=${options.dispensingUnit || 'auto'}`);
  await ensureDaguMappingsSeeded();

  const pn = await logger.readFile('../orderNumber.json');
  const prescNo = JSON.parse(pn);
  const url = process.env.API + '&orderNumber=0';
  const emrResponse = await emr.get(url);

  if (!emrResponse || !emrResponse.body) {
    return { success: false, error: 'Failed to fetch orders from OpenMRS' };
  }

  const emrData = typeof emrResponse.body === 'string' ? JSON.parse(emrResponse.body) : emrResponse.body;
  const filteredData = {};

  for (const row of emrData) {
    const matchEnc = encounterUuid && row.rowGuid === encounterUuid;
    const matchOrderNum = options.orderNumber && Number(row.orderNumber) === Number(options.orderNumber);
    const matchOrderUuid = options.orderUuid && row.order_uuid === options.orderUuid;
    if (matchEnc || matchOrderNum || matchOrderUuid) {
      if (!filteredData[row.rowGuid]) filteredData[row.rowGuid] = [];
      filteredData[row.rowGuid].push(row);
    }
  }

  if (Object.keys(filteredData).length === 0) {
    return { success: false, error: `No order found matching encounter=${encounterUuid || ''} orderNumber=${options.orderNumber || ''}` };
  }

  const mappingResponse = await mapping.mappingRequest(filteredData, {
    dispensingUnit: options.dispensingUnit || ''
  });

  const results = [];
  const sentOrderNums = [];
  for (const item of mappingResponse) {
    const r = await postOnePrescription(item, !!options.force);
    results.push(r);
    if (r.success) {
      for (const n of r.orderNumbers) sentOrderNums.push(Number(n));
    }
  }

  if (sentOrderNums.length > 0 && results.every(r => r.success)) {
    const max = Math.max(...sentOrderNums);
    if (max > (Number(prescNo.orderNumber) || 0)) {
      await logger.writeFile('../orderNumber.json', { orderNumber: max });
    }
  }

  const first = results[0] || {};
  return {
    success: results.length > 0 && results.every(r => r.success),
    encounterUuid: first.encounterUuid || encounterUuid,
    dispensingUnit: first.dispensingUnit,
    prescriptionId: first.prescriptionId,
    message: first.success
      ? `Prescription sent to ${first.dispensingUnit || 'Dagu'} as Draft (Dagu ID: ${first.prescriptionId || 'OK'})`
      : (first.error || 'Failed to send prescription to Dagu'),
    results
  };
};

module.exports.getRecentPrescriptionsOverview = async () => {
  const pn = await logger.readFile('../orderNumber.json');
  const prescNo = JSON.parse(pn);
  const ledger = loadLedger();
  const url = process.env.API + '&orderNumber=0';
  let recentEmr = [];
  try {
    const r = await emr.get(url);
    if (r && r.body) {
      const rows = typeof r.body === 'string' ? JSON.parse(r.body) : r.body;
      const byEnc = new Map();
      for (const row of rows.slice(0, 200)) {
        if (!byEnc.has(row.rowGuid)) {
          byEnc.set(row.rowGuid, []);
        }
        byEnc.get(row.rowGuid).push(row);
      }
      const groupedObj = {};
      for (const [k, v] of Array.from(byEnc.entries()).slice(0, 30)) {
        groupedObj[k] = v;
      }
      const mapped = await mapping.mappingRequest(groupedObj);
      recentEmr = mapped.map(m => {
        const ordNums = m.prescriptionDetails.map(d => String(d.orderNumber));
        const ledgerHit = ledger.find(x => x.encounterUuid === m.rowGuid);
        return {
          encounterUuid: m.rowGuid,
          patientName: m._meta.patientName,
          cardNumber: m._meta.cardNumber,
          prescriptionDate: m.prescriptionDate,
          orderNumbers: ordNums,
          itemCount: m.prescriptionDetails.length,
          drugNames: m._meta.drugNames,
          dispensingUnit: m._meta.dispensingUnitName,
          institutionId: m.institutionId,
          status: ledgerHit ? ledgerHit.status : (Number(ordNums[0] || 0) <= Number(prescNo.orderNumber) ? 'processed' : 'pending'),
          prescriptionId: ledgerHit ? ledgerHit.prescriptionId : null,
          error: ledgerHit ? ledgerHit.error : null
        };
      });
    }
  } catch (e) {
    winston.warn('Failed to load recent EMR prescriptions: ' + e.message);
  }
  return {
    success: true,
    checkpointOrderNumber: prescNo.orderNumber,
    ledger: ledger.slice(0, 50),
    recentEmr
  };
};
