const express = require('express');
const eapts = require('../modules/eapts');
const eaptsService = require('../services/index').eaptsService;
const drugSync = require('../services/drugSync').drugSync;
const dispenseService = require('../services/drugDispense').dispenseService;
const dtpService = require('../services/dtpCase').dtpService;
const addressService = require('../services/addressSync').addressService;
const mappingSync = require('../services/mappingSync');
const syncLogger = require('../modules/syncLogger');
const emr = require('../modules/emr');
const fs = require('fs');
const path = require('path');

var router = express.Router();

// Auto-poll all sync operations staggered (avoid overlapping timers across duplicate route mounts)
if (!global.__eaptsIntervalsStarted) {
  global.__eaptsIntervalsStarted = true;
  setInterval(() => {
    eaptsService().catch(err => console.error('Auto-fetch error:', err));
  }, 30000);

  setInterval(() => {
    drugSync().catch(err => console.error('Auto-drugSync error:', err));
  }, 120000);

  setInterval(() => {
    dispenseService().catch(err => console.error('Auto-dispenseSync error:', err));
  }, 45000);

  setInterval(() => {
    dtpService().catch(err => console.error('Auto-dtpSync error:', err));
  }, 50000);

  setInterval(() => {
    addressService().catch(err => console.error('Auto-addressSync error:', err));
  }, 300000);
}

// Fetch all new prescriptions from OpenMRS and send to Dagu
router.use('/fetch', (req, res) => {
  eaptsService().then(response => {
    res.send(response);
  }).catch(error => {
    res.status(500).json({ success: false, error: error.message || 'Fetch failed' });
  });
});

// Send a specific order/encounter immediately (used by Consultation Save & Send to Pharmacy)
router.post('/fetch-single', (req, res) => {
  const { encounterUuid, orderNumber, orderUuid, dispensingUnit, dispensingUnitName, force } = req.body || {};
  if (!encounterUuid && !orderNumber && !orderUuid) {
    return res.status(400).json({ success: false, error: 'encounterUuid or orderNumber is required' });
  }
  require('../services/index').eaptsServiceSingle(encounterUuid, {
    orderNumber,
    orderUuid,
    dispensingUnit: dispensingUnit || dispensingUnitName || '',
    force: force !== false
  }).then(response => {
    res.json(response);
  }).catch(error => {
    res.status(500).json({ success: false, error: error.message || 'Failed to sync prescription' });
  });
});

// Direct endpoint for Bahmni Clinical "Send to Pharmacy" & bulk send
router.post('/send-prescription', async (req, res) => {
  try {
    const body = req.body || {};
    const items = Array.isArray(body.prescriptions) ? body.prescriptions : [body];
    const seen = new Set();
    const results = [];

    for (const item of items) {
      const encounterUuid = item.encounterUuid || item.encounter_uuid || body.encounterUuid || '';
      const orderUuid = item.orderUuid || item.prescription_uuid || '';
      const orderNumber = item.orderNumber || null;
      const du = item.dispensingUnit || item.dispensing_unit || body.dispensingUnit || '';
      const key = `${encounterUuid}|${orderNumber || orderUuid || ''}|${du}`;
      if (seen.has(key)) continue;
      seen.add(key);

      if (!encounterUuid && !orderNumber && !orderUuid) continue;
      const r = await require('../services/index').eaptsServiceSingle(encounterUuid, {
        orderNumber,
        orderUuid,
        dispensingUnit: du,
        force: true
      });
      results.push(r);
    }

    if (results.length === 0) {
      return res.status(400).json({ success: false, error: 'No valid prescription identifier supplied' });
    }
    const allOk = results.every(r => r.success);
    const messages = results.map(r => r.message || r.error).filter(Boolean);
    res.status(allOk ? 200 : 502).json({
      success: allOk,
      message: messages.join('; '),
      results
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || 'Send to pharmacy failed' });
  }
});

// Recent prescriptions overview for EMR eAPTs UI
router.get('/recent-prescriptions', async (req, res) => {
  try {
    const data = await require('../services/index').getRecentPrescriptionsOverview();
    res.json(data);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Sync DTP cases
router.use('/dtpCase', (req, res) => {
  require('../services/dtpCase').dtpService().then(response => {
    res.send(response);
  }).catch(error => {
    res.status(500).json({ success: false, error: error.message || 'DTP sync failed' });
  });
});

// Sync Dagu drugs & supplies -> OpenMRS
router.use('/drugSync', (req, res) => {
  const itemUuid = (req.body && req.body.itemUuid) || (req.query && req.query.itemUuid) || null;
  drugSync(itemUuid).then(response => {
    res.send(response);
  }).catch(error => {
    res.status(500).json({ success: false, error: error.message || 'Drug sync failed' });
  });
});

// GET /drug-catalog-status
router.get('/drug-catalog-status', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await require('../services/drugSync').getDrugCatalogComparison(refresh);
    res.json(data);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message || 'Failed to compare drug catalogs' });
  }
});

// GET /drug-catalog-ids
router.get('/drug-catalog-ids', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await require('../services/drugSync').getDaguCatalogIds(refresh);
    res.json(data);
  } catch (error) {
    res.status(500).json({ success: false, daguLoaded: false, uuids: [], names: [], error: error.message });
  }
});

// Sync dispensed orders from Dagu -> OpenMRS
router.use('/drugDispense', (req, res) => {
  dispenseService().then(response => {
    res.send(response);
  }).catch(error => {
    res.status(500).json({ success: false, error: error.message || 'Dispense sync failed' });
  });
});

// Sync address hierarchy
router.use('/addressSync', (req, res) => {
  addressService().then(response => {
    res.send(response);
  }).catch(error => {
    res.status(500).json({ success: false, error: error.message || 'Address sync failed' });
  });
});

// ==================== Prescription Mapping Endpoints ====================

router.get('/prescription-mappings', (req, res) => {
  try {
    const cfg = mappingSync.getMappingConfig();
    const pushed = mappingSync.loadPushedState();
    res.json({ success: true, config: cfg, pushedCount: Object.keys(pushed).length });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/prescription-mappings', (req, res) => {
  try {
    const current = mappingSync.getMappingConfig();
    const body = req.body || {};
    const updated = {
      ...current,
      defaults: body.defaults || current.defaults,
      paymentTypes: body.paymentTypes || current.paymentTypes,
      patientTypes: body.patientTypes || current.patientTypes,
      administrations: body.administrations || current.administrations,
      frequencyTypes: body.frequencyTypes || current.frequencyTypes,
      diagnosisTypes: body.diagnosisTypes || current.diagnosisTypes
    };
    mappingSync.saveMappingConfig(updated);
    res.json({ success: true, config: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/prescription-mappings/sync', async (req, res) => {
  try {
    const forceAll = !!(req.body && req.body.force);
    const result = await mappingSync.syncMappingsToDagu(forceAll);
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/prescription-mappings/openmrs-vocabulary', async (req, res) => {
  try {
    const base = (process.env.DrugUploadEMR || 'http://openmrs:8080/openmrs/ws/rest/v1/drug').replace(/\/drug.*$/, '');
    const auth = 'Basic ' + Buffer.from((process.env.EMRUserName || 'admin') + ':' + (process.env.EMRPassword || 'Admin123')).toString('base64');
    async function omrsGet(p) {
      const r = await fetch(`${base}${p}`, { headers: { Authorization: auth, Accept: 'application/json' } });
      return r.ok ? r.json() : { results: [] };
    }
    const [locs, freqs, routes] = await Promise.all([
      omrsGet('/location?tag=Drug+dispensing+unit&v=default'),
      omrsGet('/orderfrequency?v=default&limit=100'),
      omrsGet('/concept?q=route&v=default&limit=25')
    ]);
    res.json({
      success: true,
      dispensingUnitLocations: (locs.results || []).map(l => ({ uuid: l.uuid, name: l.display })),
      frequencies: (freqs.results || []).map(f => ({ uuid: f.uuid, display: f.display, conceptUuid: f.concept && f.concept.uuid })),
      routes: (routes.results || []).map(c => ({ uuid: c.uuid, display: c.display }))
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==================== Activity Logs ====================

router.get('/logs', (req, res) => {
  const category = req.query.category || 'all';
  const limit = parseInt(req.query.limit || '100', 10);
  res.json({ success: true, logs: syncLogger.getEvents(category, limit) });
});

router.post('/logs/clear', (req, res) => {
  syncLogger.clearEvents();
  res.json({ success: true });
});

// ==================== Institutions & Location Mapping ====================

const DAGU_DU_UUIDS = [
  '8f560c88-dd90-4443-9d3e-afd1d6460bb1',
  'e3b3eb4a-d126-4d7d-9269-13053d1f5824',
  '39bed506-fb8c-4dff-8603-4a92bf7d3e57',
  'ecc18b76-a128-470d-b16a-fbc9a8bf88e9'
];

router.get('/institutions', async (req, res) => {
  try {
    const daguClient = require('../modules/daguClient');
    const cfg = daguClient.getConfig();
    const daguBase = (cfg.apiUrl || process.env.EaptsURL || 'http://host.docker.internal:5133').replace(/\/api\/Patient\/EMRPrescription.*$/, '').replace(/\/+$/, '');
    const response = await eapts.get(daguBase + '/api/Institution');
    if (response.statusCode === 200) {
      const data = typeof response.body === 'string' ? JSON.parse(response.body) : response.body;
      const all = data.model || [];
      let filtered = all.filter(i => i.institutionTypeId === 168 || DAGU_DU_UUIDS.includes(i.rowguid));
      if (filtered.length === 0) filtered = all.filter(i => i.parentInstitutionId != null);
      if (filtered.length === 0) filtered = all;
      res.json(filtered);
    } else {
      res.status(response.statusCode).json({ error: 'Failed to fetch institutions' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch institutions' });
  }
});

router.post('/setInstitution', (req, res) => {
  try {
    const { institutionId, name } = req.body || {};
    const configPath = require('../modules/envFile').file('location-mapping.json');
    let config = {};
    if (fs.existsSync(configPath)) {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    }
    const mappedByName = name && config.locationInstitutionMap && config.locationInstitutionMap[name];
    const knownDaguValues = new Set(Object.values(config.locationInstitutionMap || {}));
    // Prefer explicit Dagu rowguid, otherwise map by name (ignores OpenMRS location UUID if name matches Dagu DU!)
    const daguInstitutionId = (institutionId && knownDaguValues.has(institutionId))
      ? institutionId
      : (mappedByName || institutionId || config.defaultInstitutionId);

    const outPath = require('../modules/envFile').file('selected-institution.json');
    const selected = { institutionId: daguInstitutionId, name: name || '' };
    fs.writeFileSync(outPath, JSON.stringify(selected, null, 2));
    if (daguInstitutionId) {
      config.defaultInstitutionId = daguInstitutionId;
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    }
    res.json({ success: true, daguInstitutionId, selectedInstitution: selected });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/config-state', (req, res) => {
  try {
    const selectedPath = require('../modules/envFile').file('selected-institution.json');
    const mappingPath = require('../modules/envFile').file('location-mapping.json');
    let selectedInstitution = null;
    let locationMapping = { defaultInstitutionId: '', locationInstitutionMap: {}, loginLocationMapping: [] };
    if (fs.existsSync(selectedPath)) {
      selectedInstitution = JSON.parse(fs.readFileSync(selectedPath, 'utf8'));
    }
    if (fs.existsSync(mappingPath)) {
      locationMapping = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));
    }
    res.json({ success: true, selectedInstitution, locationMapping });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/location-mapping', (req, res) => {
  try {
    const configPath = require('../modules/envFile').file('location-mapping.json');
    const current = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
    const { defaultInstitutionId, locationInstitutionMap, loginLocationMapping } = req.body || {};
    const updated = {
      defaultInstitutionId: defaultInstitutionId || current.defaultInstitutionId || '',
      locationInstitutionMap: locationInstitutionMap || current.locationInstitutionMap || {},
      loginLocationMapping: Array.isArray(loginLocationMapping) ? loginLocationMapping : (current.loginLocationMapping || [])
    };
    fs.writeFileSync(configPath, JSON.stringify(updated, null, 2));
    res.json({ success: true, locationMapping: updated });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==================== Sponsor Mapping (OpenMRS CreditCompany -> Dagu sponsor) ====================

router.get('/sponsor-mappings', async (req, res) => {
  try {
    res.json(await require('../modules/sponsorMapping').getOverview());
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/sponsor-mappings/sync', async (req, res) => {
  try {
    const r = await require('../modules/sponsorMapping').syncByName();
    syncLogger.addEvent('mapping', 'success', `Sponsor mappings auto-matched: ${r.mapped.length} mapped, ${r.unmatched.length} unmatched`);
    res.json({ success: true, mapped: r.mapped, unmatched: r.unmatched });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/sponsor-mappings', async (req, res) => {
  try {
    const { openmrsConceptUuid, daguSponsorId } = req.body || {};
    if (!openmrsConceptUuid || !daguSponsorId) {
      return res.status(400).json({ success: false, error: 'openmrsConceptUuid and daguSponsorId are required' });
    }
    const message = await require('../modules/sponsorMapping').setManual(openmrsConceptUuid, daguSponsorId);
    res.json({ success: true, message });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/sponsor-mappings/remove', async (req, res) => {
  try {
    const { openmrsConceptUuid } = req.body || {};
    if (!openmrsConceptUuid) return res.status(400).json({ success: false, error: 'openmrsConceptUuid is required' });
    const removed = await require('../modules/sponsorMapping').remove(openmrsConceptUuid);
    res.json({ success: true, removed });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ==================== Dagu Mappings (all mappings, one page) ====================
router.use('/dagu-mappings', require('./daguMappings'))
router.use('/drug-stock', require('./drugStock'));

module.exports = router;
