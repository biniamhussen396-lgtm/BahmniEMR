const fs = require('fs');
const path = require('path');
const winston = require('winston');
const eapts = require('../modules/eapts');
const daguClient = require('../modules/daguClient');
const syncLogger = require('../modules/syncLogger');

const MAPPING_FILE = require('../modules/envFile').file('prescription-mapping.json');
const PUSHED_FILE = require('../modules/envFile').file('dagu-mappings-pushed.json');

function getMappingConfig() {
  try {
    return JSON.parse(fs.readFileSync(MAPPING_FILE, 'utf8'));
  } catch (e) {
    winston.error('Failed to read prescription-mapping.json: ' + e.message);
    return { defaults: {}, daguCatalog: {}, paymentTypes: {}, patientTypes: {}, administrations: {}, frequencyTypes: {}, diagnosisTypes: {} };
  }
}

function saveMappingConfig(cfg) {
  fs.writeFileSync(MAPPING_FILE, JSON.stringify(cfg, null, 2));
}

function loadPushedState() {
  try {
    if (fs.existsSync(PUSHED_FILE)) {
      return JSON.parse(fs.readFileSync(PUSHED_FILE, 'utf8'));
    }
  } catch (e) {}
  return {};
}

function savePushedState(state) {
  try {
    fs.writeFileSync(PUSHED_FILE, JSON.stringify(state, null, 2));
  } catch (e) {}
}

function getDaguBaseUrl() {
  const cfg = daguClient.getConfig();
  return (cfg.apiUrl || process.env.DaguApiUrl || 'http://host.docker.internal:5133').replace(/\/+$/, '');
}

/**
 * Push all configured OpenMRS -> Dagu mappings (plus Dagu self-mappings)
 * into Dagu's mapping.* tables via /api/Patient/*Mapping so Dagu's
 * SavePrescription never throws NullReferenceException.
 */
async function syncMappingsToDagu(forceAll = false) {
  const cfg = getMappingConfig();
  const base = getDaguBaseUrl();
  const pushed = forceAll ? {} : loadPushedState();
  const stats = { pushed: 0, skipped: 0, failed: 0, errors: [] };

  const UUID_HYPHEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  async function pushOne(category, endpoint, emrRowguid, daguId, daguRowguid, idField, uuidField) {
    if (!emrRowguid || !daguId || !daguRowguid) return;
    // Skip non-hyphenated CIEL UUIDs when pushing to Dagu Guid fields; mapping.js maps them locally beforehand
    if (!UUID_HYPHEN_RE.test(emrRowguid)) {
      stats.skipped++;
      return;
    }
    const key = `${category}:${emrRowguid}`;
    if (!forceAll && pushed[key] === daguRowguid) {
      stats.skipped++;
      return;
    }
    // Never push a key Dagu already has: duplicate rows break Dagu's SingleAsync lookups
    try {
      const existing = await require('../modules/daguKeys').countKey(category, emrRowguid);
      if (existing > 0) {
        pushed[key] = daguRowguid;
        stats.skipped++;
        return;
      }
    } catch (e) {
      // Dagu DB not reachable: do not push blindly
      stats.failed++;
      stats.errors.push({ category, emrRowguid, error: 'existence check failed: ' + e.message });
      return;
    }
    const payload = {
      [idField]: parseInt(daguId, 10),
      [uuidField]: daguRowguid,
      emrRowguid: emrRowguid,
      isActive: true
    };
    try {
      const resp = await eapts.post(`${base}/api/Patient/${endpoint}`, payload);
      if (resp.statusCode === 200 && (!resp.body || resp.body.result === undefined || resp.body.result === 0)) {
        pushed[key] = daguRowguid;
        stats.pushed++;
      } else {
        stats.failed++;
        stats.errors.push({ category, emrRowguid, error: `HTTP ${resp.statusCode}` });
      }
    } catch (err) {
      stats.failed++;
      stats.errors.push({ category, emrRowguid, error: err.message });
    }
  }

  const catalog = cfg.daguCatalog || {};

  // 1. Self-map Dagu's own UUIDs so sending canonical Dagu UUIDs in EMRPrescription always resolves
  for (const pt of (catalog.paymentTypes || [])) {
    await pushOne('paymentTypes', 'PaymentTypeMapping', pt.rowguid, pt.id, pt.rowguid, 'paymentTypeId', 'paymentTypeRowguid');
  }
  for (const pt of (catalog.patientTypes || [])) {
    await pushOne('patientTypes', 'PatientTypeMapping', pt.rowguid, pt.id, pt.rowguid, 'patientTypeId', 'patientTypeRowguid');
  }
  for (const adm of (catalog.administrations || [])) {
    await pushOne('administrations', 'AdministrationMapping', adm.rowguid, adm.id, adm.rowguid, 'administrationId', 'administrationRowguid');
  }
  for (const frq of (catalog.frequencyTypes || [])) {
    await pushOne('frequencyTypes', 'FrequencyTypeMapping', frq.rowguid, frq.id, frq.rowguid, 'frequencyTypeId', 'frequencyTypeRowguid');
  }

  // 2. Push OpenMRS -> Dagu mappings
  for (const [emrUuid, m] of Object.entries(cfg.paymentTypes || {})) {
    await pushOne('paymentTypes', 'PaymentTypeMapping', emrUuid, m.daguId, m.daguRowguid, 'paymentTypeId', 'paymentTypeRowguid');
  }
  for (const [emrUuid, m] of Object.entries(cfg.patientTypes || {})) {
    await pushOne('patientTypes', 'PatientTypeMapping', emrUuid, m.daguId, m.daguRowguid, 'patientTypeId', 'patientTypeRowguid');
  }
  for (const [emrUuid, m] of Object.entries(cfg.administrations || {})) {
    await pushOne('administrations', 'AdministrationMapping', emrUuid, m.daguId, m.daguRowguid, 'administrationId', 'administrationRowguid');
  }
  for (const [emrUuid, m] of Object.entries(cfg.frequencyTypes || {})) {
    await pushOne('frequencyTypes', 'FrequencyTypeMapping', emrUuid, m.daguId, m.daguRowguid, 'frequencyTypeId', 'frequencyTypeRowguid');
  }
  for (const [emrUuid, m] of Object.entries(cfg.diagnosisTypes || {})) {
    await pushOne('diagnosisTypes', 'DiagnosisTypeMapping', emrUuid, m.daguId, m.daguRowguid, 'diagnosisTypeId', 'diagnosisTypeRowguid');
  }

  savePushedState(pushed);
  syncLogger.addEvent(
    'mapping',
    stats.failed > 0 ? 'warning' : 'success',
    `Prescription Mappings synced to Dagu: Pushed ${stats.pushed}, Already synced ${stats.skipped}, Failed ${stats.failed}`
  );
  return { success: true, ...stats };
}

function getMappedOrFallback(categoryMap, inputUuid, fallbackUuid) {
  if (inputUuid && categoryMap && categoryMap[inputUuid] && categoryMap[inputUuid].daguRowguid) {
    return categoryMap[inputUuid].daguRowguid;
  }
  // If inputUuid is already one of our target daguRowguids, pass through
  if (inputUuid && categoryMap) {
    for (const m of Object.values(categoryMap)) {
      if (m && m.daguRowguid === inputUuid) return inputUuid;
    }
  }
  return fallbackUuid;
}

module.exports = {
  getMappingConfig,
  saveMappingConfig,
  syncMappingsToDagu,
  getMappedOrFallback,
  loadPushedState
};
