const winston = require('winston');
const path = require('path');
const fs = require('fs');
const mappingSync = require('../services/mappingSync');

const configPath = require('./envFile').file('location-mapping.json');
const selectedInstitutionPath = require('./envFile').file('selected-institution.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loadSelectedInstitution() {
  try {
    const data = fs.readFileSync(selectedInstitutionPath, 'utf8');
    const parsed = JSON.parse(data);
    if (parsed.institutionId) return parsed.institutionId;
  } catch (e) {}
  return null;
}

function loadLocationConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    winston.warn('Failed to load location-mapping.json, using defaults: ' + e.message);
    return {
      defaultInstitutionId: '8f560c88-dd90-4443-9d3e-afd1d6460bb1',
      locationInstitutionMap: {},
      loginLocationMapping: [],
    };
  }
}

function matchNameInConfig(rawName, config) {
  if (!rawName) return null;
  const trimmed = String(rawName).trim();
  const { locationInstitutionMap = {}, loginLocationMapping = [] } = config;

  // Exact match
  if (locationInstitutionMap[trimmed]) return locationInstitutionMap[trimmed];

  // Case-insensitive exact match
  const lower = trimmed.toLowerCase();
  for (const [k, v] of Object.entries(locationInstitutionMap)) {
    if (k.toLowerCase() === lower) return v;
  }

  // Known Dagu rowguid passed directly
  if (UUID_RE.test(trimmed)) {
    const knownDaguIds = new Set(Object.values(locationInstitutionMap));
    if (knownDaguIds.has(trimmed)) return trimmed;
  }

  // Keyword rule match
  const upper = trimmed.toUpperCase();
  for (const rule of loginLocationMapping) {
    if (!rule.keywords || !rule.dispUnit) continue;
    for (const kw of rule.keywords) {
      if (upper.includes(String(kw).toUpperCase())) {
        return locationInstitutionMap[rule.dispUnit] || null;
      }
    }
  }
  return null;
}

function resolveInstitutionId(locationName, explicitDispensingUnit) {
  const config = loadLocationConfig();
  const defaultId = config.defaultInstitutionId || '8f560c88-dd90-4443-9d3e-afd1d6460bb1';

  // 1. Per-order / explicit dispensing unit from "Order Drug -> Dispensing Unit"
  if (explicitDispensingUnit) {
    const fromExplicit = matchNameInConfig(explicitDispensingUnit, config);
    if (fromExplicit) return fromExplicit;
  }

  // 2. Encounter / login location from OpenMRS
  if (locationName) {
    const fromLoc = matchNameInConfig(locationName, config);
    if (fromLoc) return fromLoc;
  }

  // 3. Fallback to saved default institution in selected-institution.json
  return loadSelectedInstitution() || defaultId;
}

function resolveInstitutionName(institutionId) {
  const config = loadLocationConfig();
  for (const [name, uuid] of Object.entries(config.locationInstitutionMap || {})) {
    if (uuid === institutionId) return name;
  }
  const sel = (() => {
    try { return JSON.parse(fs.readFileSync(selectedInstitutionPath, 'utf8')); } catch (e) { return null; }
  })();
  if (sel && sel.institutionId === institutionId && sel.name) return sel.name;
  return institutionId;
}

function parseAdditionalNote(rawNote) {
  const result = { text: '', dispensingUnit: '' };
  if (!rawNote || typeof rawNote !== 'string') return result;
  const trimmed = rawNote.trim();
  if (!trimmed) return result;

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.dispensingUnit && typeof obj.dispensingUnit === 'string') {
        result.dispensingUnit = obj.dispensingUnit.trim();
      } else if (obj.dispensingUnit && obj.dispensingUnit.name) {
        result.dispensingUnit = String(obj.dispensingUnit.name).trim();
      }
      const parts = [];
      if (obj.instructions) parts.push(String(obj.instructions).trim());
      if (obj.additionalInstructions) parts.push(String(obj.additionalInstructions).trim());
      if (obj.morningDose || obj.afternoonDose || obj.eveningDose) {
        const varParts = [];
        if (obj.morningDose) varParts.push(`Morning: ${obj.morningDose}`);
        if (obj.afternoonDose) varParts.push(`Afternoon: ${obj.afternoonDose}`);
        if (obj.eveningDose) varParts.push(`Evening: ${obj.eveningDose}`);
        if (varParts.length) parts.push('Variable Dose: ' + varParts.join(', '));
      }
      result.text = parts.filter(Boolean).join('; ');
      return result;
    } catch (e) {
      // fall through to legacy comma-separated string handling
    }
  }

  const duMatch = trimmed.match(/DU:([^,}]+)/i);
  if (duMatch && duMatch[1]) {
    result.dispensingUnit = duMatch[1].trim();
  }
  const clean = trimmed
    .replace(/[`~@#$%^&*()_|+\=?;'"<>\{\}\[\]\\\/]/gi, ' ')
    .replace(/DU:[^,]+,?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  result.text = clean;
  return result;
}

function computeQuantity(row) {
  const rawQty = Number(row.quantity);
  const rawDose = Number(row.dose);
  const strengthMatch = row.strength !== undefined && row.strength !== null
    ? String(row.strength).match(/(\d+(?:\.\d+)?)/)
    : null;
  const strengthNum = strengthMatch ? Number(strengthMatch[1]) : 1;

  if (Number.isFinite(rawQty) && rawQty > 0) {
    if (Number.isFinite(rawDose) && rawDose > 0 && rawQty >= rawDose) {
      const calc = rawQty / rawDose;
      if (Number.isFinite(calc) && calc >= 1) return Math.round(calc);
    }
    if (strengthNum > 1 && rawQty >= strengthNum) {
      return Math.ceil(rawQty / strengthNum);
    }
    return Math.max(1, Math.round(rawQty));
  }
  return 1;
}

function computeDurationDays(row) {
  const dur = Number(row.numberOfDuration) || 1;
  if (row.duration_units === 53629) return dur * 7;
  if (row.duration_units === 53588) return dur * 30;
  return dur;
}

// Dagu requires a phone number: fall back to a placeholder when the patient has none
const DEFAULT_PHONE = '0900000000';
function normalizePhone(raw) {
  const p = String(raw == null ? '' : raw).trim();
  return p ? p : DEFAULT_PHONE;
}

// Dagu age must be 1-120 with ageType Years | Months | Days.
// Under 1 year -> Months; under 1 month -> Days.
function computeDaguAge(birthdate, now = new Date()) {
  const b = new Date(birthdate);
  if (isNaN(b.getTime()) || b > now) return null;
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months >= 12) return { age: Math.min(Math.floor(months / 12), 120), ageType: 'Years' };
  if (months >= 1) return { age: months, ageType: 'Months' };
  const days = Math.floor((now - b) / 86400000);
  return { age: Math.max(days, 1), ageType: 'Days' };
}

async function applyDaguAges(sendData) {
  const emr = require('./emr');
  for (const item of sendData) {
    const pt = item && item.patient;
    if (!pt || !pt.rowGuid) continue;
    try {
      const birthdate = await emr.getPatientBirthdate(pt.rowGuid);
      const a = birthdate ? computeDaguAge(birthdate) : null;
      winston.info('[eAPTs age] patient=' + pt.rowGuid + ' birthdate=' + birthdate + ' -> ' + (a ? a.age + ' ' + a.ageType : 'unchanged ' + pt.age + ' ' + pt.ageType) + ' phone=' + pt.phoneNumber);
      if (a) { pt.age = a.age; pt.ageType = a.ageType; }
    } catch (e) {
      winston.warn('Age lookup failed for ' + pt.rowGuid + ': ' + e.message);
    }
  }
  return sendData;
}

// Dagu payment type "Credit" (code CRD) - the only type for which Dagu reads sponsorName
const DAGU_CREDIT_ROWGUID = 'f72199ee-509f-4087-88cd-c743052b3bae';
// Dagu payment type "Free" (code FR)
const DAGU_FREE_ROWGUID = '4a9afabb-f066-4267-a943-e489409368f3';

/**
 * Make each payload safe for Dagu's SavePrescription (no changes to Dagu itself):
 *  - every payment/patient-type/frequency/route/diagnosis value becomes a key that has
 *    exactly ONE row in Dagu's mapping tables (see daguKeys.js);
 *  - Credit patients get the mapped Dagu sponsor name, or null (never "", which makes
 *    Dagu try to create a nameless sponsor and crash).
 * If a value can't be resolved, the item gets _meta.holdReason and is NOT sent.
 */
// ---- OpenMRS address -> Dagu woreda / kebele / house no; CBHI agreed woreda -> Dagu CBHI sponsor ----
// Dagu shows Region and Zone from the woreda, so a correct woreda id fills all three.
const PLACE_CACHE = { units: null, unitsAt: 0, sponsors: null, sponsorsAt: 0 };
const PLACE_CACHE_MS = 6 * 3600 * 1000;
const PLACE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function normPlace(s) {
  return String(s || '').toLowerCase().replace(/[\u2019'`]/g, '')
    .replace(/\b(regional state|region|zone|woreda|wereda|special|city administration|administration)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').replace(/\bwollo\b/g, 'wello').trim();
}
function isJunkValue(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t || /^(n\/?a|none|null|-|0)$/i.test(t)) return true;
  try { return !!require('./paymentDetail').isJunk(t); } catch (e) { return false; }
}
async function daguAdminUnits() {
  if (PLACE_CACHE.units && Date.now() - PLACE_CACHE.unitsAt < PLACE_CACHE_MS) return PLACE_CACHE.units;
  const r = await require('./daguClient').getAdministrativeUnit();
  const m = r && r.body && r.body.model;
  if (Array.isArray(m) && m.length) { PLACE_CACHE.units = m; PLACE_CACHE.unitsAt = Date.now(); }
  return PLACE_CACHE.units || [];
}
async function daguSponsorList() {
  if (PLACE_CACHE.sponsors && Date.now() - PLACE_CACHE.sponsorsAt < 3600 * 1000) return PLACE_CACHE.sponsors;
  const r = await require('./daguClient').getPatientSponsors();
  const m = r && r.body && r.body.model;
  if (Array.isArray(m)) { PLACE_CACHE.sponsors = m; PLACE_CACHE.sponsorsAt = Date.now(); }
  return PLACE_CACHE.sponsors || [];
}
/** Dagu woreda rowguid for an OpenMRS address (by name; region, then zone, settle duplicates), or null. */
async function resolveWoredaId(addr) {
  if (!addr) return null;
  const given = String(addr.woredaUuid || '').trim();
  if (PLACE_UUID_RE.test(given)) return given;
  const units = await daguAdminUnits();
  for (const cand of [addr.woreda, addr.cityVillage]) {
    if (isJunkValue(cand)) continue;
    const w = normPlace(cand);
    if (!w) continue;
    let m = units.filter(u => normPlace(u.woredaName) === w);
    if (m.length > 1 && addr.region) { const r = m.filter(u => normPlace(u.regionName) === normPlace(addr.region)); if (r.length) m = r; }
    if (m.length > 1 && addr.zone) { const z = m.filter(u => normPlace(u.zoneName) === normPlace(addr.zone)); if (z.length) m = z; }
    if (m.length > 1) { const raw = String(cand).trim().toLowerCase().replace(/\s+/g, ' '); const x = m.filter(u => String(u.woredaName).trim().toLowerCase().replace(/\s+/g, ' ') === raw); if (x.length) m = x; }
    if (m.length === 1) return m[0].woredaRowGuid;
  }
  return null;
}
/** Dagu CBHI sponsor for an OpenMRS CBHIAgreedWoreda (sponsor linked to that woreda, or named '<woreda> CBHI'), or null. */
async function resolveCbhiSponsor(woredaName) {
  if (isJunkValue(woredaName)) return null;
  const w = normPlace(woredaName);
  if (!w) return null;
  const list = (await daguSponsorList()).filter(x => x && x.isActive !== false && x.name);
  const s = list.find(x => x.woreda && normPlace(x.woreda.name) === w) ||
            list.find(x => /\bcbhi\b/i.test(x.name) && normPlace(String(x.name).replace(/\bcbhi\b/ig, ' ')) === w);
  return s ? { id: s.id, name: s.name } : null;
}
/** Fill woreda id, kebele and house number on the Dagu patient from the OpenMRS address (never overwrites a value already set). */
async function applyPatientAddress(pt, addr, meta) {
  if (!pt || !addr) return;
  try {
    if (!pt.woredaId) {
      pt.woredaId = await resolveWoredaId(addr);
      if (!pt.woredaId && meta) meta.woredaUnmatched = [addr.region, addr.zone, addr.woreda || addr.cityVillage].filter(Boolean).join(' / ');
    }
  } catch (e) { winston.warn('[address] Dagu woreda lookup failed: ' + e.message); }
  if (!pt.kebele && !isJunkValue(addr.kebele)) pt.kebele = String(addr.kebele).trim().slice(0, 50);
  if (!pt.houseNumber && !isJunkValue(addr.houseNumber)) pt.houseNumber = String(addr.houseNumber).trim().slice(0, 50);
}

async function applyDaguKeysAndSponsor(sendData) {
  const daguKeys = require('./daguKeys');
  const emr = require('./emr');
  const sponsorMapping = require('./sponsorMapping');
  for (const item of sendData) {
    item._meta = item._meta || {};
    try {
      const pt = item.patient || {};
      // Payment type + Payment Detail (child type in Dagu) + sponsor + insurance number
      const paymentDetail = require('./paymentDetail');
      const ptRow = String(pt.paymentTypeId || '').toLowerCase();
      let parentCode = null;
      let preset = null;
      if (ptRow === DAGU_CREDIT_ROWGUID) parentCode = 'CRD';
      else if (ptRow === DAGU_FREE_ROWGUID) parentCode = 'FR';
      else {
        const k = (await paymentDetail.children()).find(x => x.rowguid === ptRow);
        if (k) { parentCode = k.parent_code; preset = k; }
      }
      let billing = {};
      try { billing = (await emr.getPatientPaymentType(pt.rowGuid)) || {}; } catch (e) { billing = {}; }
      await applyPatientAddress(pt, billing.address, item._meta);
      if (parentCode) {
        const detail = preset || await paymentDetail.resolve(parentCode, billing.attributes);
        if (parentCode === 'CRD') {
          // Dagu links a sponsor only when the type sent is plain Credit, so send Credit and
          // set the detail (CBHI, Staff, ...) on the patient right after a successful send.
          item._meta.creditCompanyUuid = billing.creditCompanyUuid;
          const cbhiWoreda = billing.attributes && billing.attributes.CBHIAgreedWoreda;
          let sponsor = null;
          if (/cbhi/i.test(String(billing.creditType || ''))) {
            sponsor = await resolveCbhiSponsor(cbhiWoreda);
            if (sponsor) item._meta.sponsorSource = 'CBHI agreed woreda';
          }
          if (!sponsor) { sponsor = sponsorMapping.lookup(billing.creditCompanyUuid); if (sponsor) item._meta.sponsorSource = 'credit company'; }
          if (!sponsor) {
            sponsor = sponsorMapping.lookup('__default__');
            if (sponsor) {
              item._meta.sponsorSource = 'default';
              winston.warn('[sponsor] card ' + pt.cardNumber + ': no Dagu sponsor from OpenMRS (credit type "' + (billing.creditType || '') + '", company "' + (billing.creditCompany || '') + '", CBHI woreda "' + (cbhiWoreda || '') + '") -> default ' + sponsor.name);
            }
          }
          if (!sponsor) {
            throw new Error('Credit patient ' + pt.cardNumber + ': credit company is not mapped to a Dagu sponsor (map it on the Sponsors page, or set a default Credit sponsor)');
          }
          pt.sponsorName = sponsor.name;
          pt.paymentTypeId = DAGU_CREDIT_ROWGUID;
          pt.insuranceNumber = paymentDetail.isJunk(billing.referenceNumber) ? null : String(billing.referenceNumber).trim();
          if (detail) item._meta.creditDetail = { id: detail.id, name: detail.name, parentId: detail.parent_id };
          else winston.warn('[payment-detail] Credit patient ' + pt.cardNumber + ': credit type "' + (billing.creditType || '') + '" not matched to a Dagu payment detail');
        } else {
          pt.sponsorName = null;
          pt.paymentTypeId = detail ? detail.rowguid : DAGU_FREE_ROWGUID;
        }
        item._meta.paymentDetailName = detail ? detail.name : null;
      } else if (pt.sponsorName === '') {
        pt.sponsorName = null;
      }
      if (pt.paymentTypeId) pt.paymentTypeId = await daguKeys.resolveKey('payment', pt.paymentTypeId);
      if (pt.patientTypeId) pt.patientTypeId = await daguKeys.resolveKey('patientType', pt.patientTypeId);
      const itemUnitMapping = require('./itemUnitMapping');
      const drugByUnit = item._meta.drugByItemUnit || {};
      const unknownDrugs = [];
      for (const d of item.prescriptionDetails || []) {
        try {
          d.itemUnitId = await itemUnitMapping.resolve(d.itemUnitId, drugByUnit[String(d.itemUnitId || '').toLowerCase()]);
        } catch (e) {
          if (!e.unmappedDrug) throw e;
          unknownDrugs.push(e.unmappedDrug.drugName || e.unmappedDrug.openmrsId);
        }
      }
      if (unknownDrugs.length) {
        item._meta.unmappedDrugs = unknownDrugs;
        throw new Error('drug not in this Dagu (map it in item-unit-mapping.json): ' + unknownDrugs.join(', '));
      }
      for (const d of item.prescriptionDetails || []) {
        if (d.frequencyTypeId) d.frequencyTypeId = await daguKeys.resolveKey('frequency', d.frequencyTypeId);
        if (d.administrationId) d.administrationId = await daguKeys.resolveKey('administration', d.administrationId);
      }
      // Diagnoses from the OpenMRS encounter (or visit): coded and free-text.
      await require('./diagnoses').applyToItem(item);
      const keptDx = [];
      const droppedDx = [];
      for (const d of item.prescriptionDiagnosis || []) {
        if (!d.diagnosisTypeId) continue;
        try { d.diagnosisTypeId = await daguKeys.resolveKey('diagnosis', d.diagnosisTypeId); keptDx.push(d); }
        catch (e) { droppedDx.push(d.diagnosisTypeId); winston.warn('[diagnosis] not sent as a diagnosis (' + e.message + ')'); }
      }
      item.prescriptionDiagnosis = keptDx;
      if (droppedDx.length && item._meta.diagnoses) item._meta.diagnoses.dropped = droppedDx;
    } catch (e) {
      item._meta.holdReason = 'Not sent: ' + e.message;
      winston.warn('[dagu-keys] holding prescription ' + item.rowGuid + ': ' + e.message);
    }
  }
  return sendData;
}

function mappingRequest(emrData, options = {}) {
  return new Promise((resolve) => {
    const sendData = [];
    const mapCfg = mappingSync.getMappingConfig();
    const defaults = mapCfg.defaults || {};

    const removeDuplicateJSON = (arr) => {
      const uniqueArray = [];
      for (const item of arr) {
        const s = JSON.stringify(item);
        if (!uniqueArray.some((obj) => JSON.stringify(obj) === s)) {
          uniqueArray.push(item);
        }
      }
      return uniqueArray;
    };

    for (const key in emrData) {
      const rows = emrData[key];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const head = rows[0];
      const gender = head.sex === 'M' ? 'Male' : head.sex === 'F' ? 'Female' : 'Other';

      const PrescriptionDetails = [];
      const DiagnosisDetail = [];
      const unmappedDiagNames = [];
      let orderDispensingUnit = options.dispensingUnit || '';

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const parsedNote = parseAdditionalNote(row.additionalNote);
        if (!orderDispensingUnit && parsedNote.dispensingUnit) {
          orderDispensingUnit = parsedNote.dispensingUnit;
        }

        const exists = PrescriptionDetails.some((item) => item.orderNumber === row.orderNumber);
        if (!exists && UUID_RE.test(String(row.itemUnitId || '').trim())) {
          const mappedAdmin = mappingSync.getMappedOrFallback(
            mapCfg.administrations,
            row.administrationId,
            defaults.administrationUuid || '63394b68-2cbd-49af-b359-b9bba3f07e52'
          );
          const mappedFreq = mappingSync.getMappedOrFallback(
            mapCfg.frequencyTypes,
            row.frequencyTypeId,
            defaults.frequencyTypeUuid || '44bead48-74a0-4107-a09d-e52be2c25803'
          );

          PrescriptionDetails.push({
            numberOfDuration: computeDurationDays(row),
            administrationId: mappedAdmin,
            frequencyTypeId: mappedFreq,
            itemUnitId: String(row.itemUnitId).trim(),
            quantity: computeQuantity(row),
            orderNumber: row.orderNumber,
            additionalNote: parsedNote.text || '',
          });
        }

        if (row.diagnosises && String(row.diagnosises).trim() !== '') {
          const diagUuids = String(row.diagnosises).split('#').map(s => s.trim()).filter(Boolean);
          const diagNameList = row.diagnosis_names ? String(row.diagnosis_names).split('#').map(s => s.trim()) : [];
          diagUuids.forEach((dUuid, idx) => {
            const mappedDiag = mapCfg.diagnosisTypes && mapCfg.diagnosisTypes[dUuid];
            if (mappedDiag && mappedDiag.daguRowguid && UUID_RE.test(mappedDiag.daguRowguid)) {
              DiagnosisDetail.push({
                diagnosisTypeId: mappedDiag.daguRowguid,
                additionalInfo: row.additionalInfo && !String(row.additionalInfo).startsWith('#') ? row.additionalInfo : '',
              });
            } else if (diagNameList[idx]) {
              unmappedDiagNames.push(diagNameList[idx]);
            }
          });
        }
      }

      if (unmappedDiagNames.length > 0 && PrescriptionDetails.length > 0) {
        const diagNote = 'Dx: ' + Array.from(new Set(unmappedDiagNames)).join(', ');
        PrescriptionDetails[0].additionalNote = PrescriptionDetails[0].additionalNote
          ? `${PrescriptionDetails[0].additionalNote} | ${diagNote}`
          : diagNote;
      }

      const institutionId = resolveInstitutionId(head.location_name, orderDispensingUnit);

      // Patient Type: check INPATIENT care_setting / visit_type or explicit patientTypeId
      const isInpatient = String(head.care_setting || '').toUpperCase() === 'INPATIENT' ||
        String(head.visit_type || '').toUpperCase().includes('IPD') ||
        String(head.visit_type || '').toUpperCase().includes('INPATIENT');
      const rawPatientType = isInpatient ? '1bd1a227-3f8c-4879-88ec-8f3b9c2692d3' : head.patientTypeId;
      const patientTypeId = mappingSync.getMappedOrFallback(
        mapCfg.patientTypes,
        rawPatientType,
        defaults.patientTypeUuid || 'c5129e01-02b6-44e5-8386-7f5c5a7f9266'
      );

      // Payment Type: map OpenMRS concept UUID (By Cash/Free/Credit/CBHI) to Dagu common.payment_type
      const paymentTypeId = mappingSync.getMappedOrFallback(
        mapCfg.paymentTypes,
        head.paymentType,
        defaults.paymentTypeUuid || 'b25e8721-4d82-49e7-8c4e-0b6667eab8aa'
      );

      const rawWoreda = String(head.woredaId || '').trim();
      const woredaId = UUID_RE.test(rawWoreda) ? rawWoreda : null;

      sendData.push({
        prescriber: {
          firstName: head.prescriber_firstName || 'Doctor',
          middleName: head.prescriber_middleName || '',
          lastName: head.prescriber_lastName || '',
          qualification: head.prescriber_role != null ? head.prescriber_role : 'Doctor',
          registrationNumber: head.prescriber_registrationNumber || '',
          rowGuid: head.prescriber_rowGuid,
        },
        patient: {
          paymentTypeId,
          sponsorName: head.sponsorName || null,
          patientTypeId,
          firstName: head.firstName || 'Unknown',
          middleName: head.middleName || 'N/A',
          lastName: head.lastName || 'N/A',
          phoneNumber: normalizePhone(head.phoneNumber),
          age: Number.isFinite(Number(head.age)) ? Number(head.age) : 0,
          ageType: 'Years',
          weight: Number(head.weight) || 0,
          sex: gender,
          houseNumber: head.houseNumber || '',
          cardNumber: head.cardNumber || '',
          rowGuid: head.patient_rowGuid,
          woredaId,
        },
        prescriptionDetails: PrescriptionDetails,
        rowGuid: head.rowGuid,
        institutionId,
        prescriptionDiagnosis: removeDuplicateJSON(DiagnosisDetail),
        prescriptionDate: head.prescriptionDate,
        _meta: {
          encounterUuid: head.rowGuid,
          dispensingUnitName: resolveInstitutionName(institutionId),
          patientName: [head.firstName, head.middleName, head.lastName].filter(Boolean).join(' '),
          cardNumber: head.cardNumber || '',
          drugNames: rows.map(r => r.drug_name).filter(Boolean),
          drugByItemUnit: rows.reduce((m, r) => { if (r.itemUnitId) m[String(r.itemUnitId).trim().toLowerCase()] = r.drug_name || ''; return m; }, {})
        }
      });
    }

    return resolve(applyDaguAges(sendData).then(applyDaguKeysAndSponsor));
  });
}

module.exports.mappingRequest = mappingRequest;
module.exports.resolveInstitutionId = resolveInstitutionId;
module.exports.resolveInstitutionName = resolveInstitutionName;
module.exports.computeDaguAge = computeDaguAge;
module.exports.normalizePhone = normalizePhone;
module.exports.resolveWoredaId = resolveWoredaId;
module.exports.resolveCbhiSponsor = resolveCbhiSponsor;
module.exports.applyPatientAddress = applyPatientAddress;
