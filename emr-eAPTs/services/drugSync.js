const winston = require('winston');
const eapts = require('../modules/eapts');
const daguClient = require('../modules/daguClient');
const syncLogger = require('../modules/syncLogger');

let catalogCache = null;
let catalogCacheAt = 0;
let syncInProgress = false;
const CACHE_TTL_MS = 60000;

function normalizeDrugName(name) {
  return (name || '')
    .toLowerCase()
    .replace(/\s*-\s*/g, '-')
    .replace(/in\(/g, 'in (')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatOpenMrsDrugName(rawName) {
  return String(rawName || '')
    .replace(/null/g, 'N/A')
    .replace(/ - /g, '-')
    .replace(/in\(/g, 'in (')
    .replace(/\s+/g, ' ')
    .trim();
}

function getDaguBaseUrl() {
  const cfg = daguClient.getConfig();
  const base = (cfg.apiUrl || process.env.DaguApiUrl || '').replace(/\/+$/, '');
  if (base) return base;
  const legacy = (process.env.DrugSyncEaptsURL || '').replace(/\/api\/Patient\/.*$/, '').replace(/\/+$/, '');
  return legacy || 'http://host.docker.internal:5133';
}

function getOpenMrsBaseUrl() {
  const drugUrl = process.env.DrugUploadEMR || 'http://openmrs:8080/openmrs/ws/rest/v1/drug';
  return drugUrl.replace(/\/drug.*$/, '');
}

function getOpenMrsAuthHeader() {
  const u = process.env.EMRUserName || 'admin';
  const p = process.env.EMRPassword || 'Admin123';
  return 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');
}

async function omrsFetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Authorization': getOpenMrsAuthHeader(),
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (e) {
    body = text;
  }
  return { statusCode: res.status, body };
}

async function fetchDaguEndpointList(path) {
  const url = `${getDaguBaseUrl()}${path}`;
  const resp = await eapts.get(url);
  if (resp.statusCode !== 200) {
    throw new Error(`Dagu ${path} returned HTTP ${resp.statusCode}`);
  }
  const parsed = typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body;
  return Array.isArray(parsed && parsed.model) ? parsed.model : [];
}

/**
 * Fetch ALL Dagu drugs and medical supplies across FacilityItemUnit, DuItems, and ItemUnit.
 * Enriches items that have non-unique productNames in FacilityItemUnit (e.g. Set - in(Each))
 * using the detailed itemName from ItemUnit while preserving canonical itemUuid.
 */
async function fetchAllDaguCatalogItems() {
  const results = await Promise.allSettled([
    fetchDaguEndpointList('/api/Patient/FacilityItemUnit'),
    fetchDaguEndpointList('/api/Patient/DuItems'),
    fetchDaguEndpointList('/api/Patient/ItemUnit')
  ]);

  const facItems = results[0].status === 'fulfilled' ? results[0].value : [];
  const duItems = results[1].status === 'fulfilled' ? results[1].value : [];
  const itemUnits = results[2].status === 'fulfilled' ? results[2].value : [];

  if (facItems.length === 0 && duItems.length === 0) {
    const err = (results[0].reason || results[1].reason);
    throw new Error('Failed to fetch Dagu drug/supply catalog: ' + (err ? err.message : 'Empty response'));
  }

  const duUuidSet = new Set(duItems.map(x => x.itemUuid).filter(Boolean));
  const itemUnitByUuid = new Map();
  for (const iu of itemUnits) {
    if (iu && iu.itemUnitRowguid) {
      itemUnitByUuid.set(iu.itemUnitRowguid, iu);
    }
  }

  // Merge FacilityItemUnit + DuItems deduplicated by itemUuid (DuItems metadata overlaid if needed)
  const mergedMap = new Map();
  for (const it of facItems) {
    if (it && it.itemUuid) mergedMap.set(it.itemUuid, { ...it });
  }
  for (const it of duItems) {
    if (it && it.itemUuid) {
      mergedMap.set(it.itemUuid, { ...(mergedMap.get(it.itemUuid) || {}), ...it });
    }
  }

  // Count productName collisions so generic names like "Set -  in(Each)" get distinguished from ItemUnit
  const prodNameCounts = new Map();
  for (const it of mergedMap.values()) {
    const normP = normalizeDrugName(it.productName);
    prodNameCounts.set(normP, (prodNameCounts.get(normP) || 0) + 1);
  }

  const finalList = [];
  for (const it of mergedMap.values()) {
    const iu = itemUnitByUuid.get(it.itemUuid);
    let productName = it.productName || '';
    const normP = normalizeDrugName(productName);
    if ((prodNameCounts.get(normP) || 0) > 1 && iu && iu.itemName) {
      const unitPart = iu.unitName || it.unit || 'Each';
      productName = `${iu.itemName.trim()} in (${unitPart.trim()})`;
    }
    const cleanGeneric = String(it.genericName || (iu && iu.itemName) || productName || '').replace(/\s+/g, ' ').trim();
    const dosage = it.dosage != null && String(it.dosage).trim() !== '' ? String(it.dosage).trim() : null;
    finalList.push({
      itemUuid: it.itemUuid,
      productName: productName.replace(/\s+/g, ' ').trim(),
      genericName: cleanGeneric,
      strength: it.strength || '',
      dosage: dosage,
      unit: it.unit || (iu && iu.unitName) || '',
      inActiveDu: duUuidSet.has(it.itemUuid),
      itemType: dosage ? 'Drug' : 'Supply / Consumable'
    });
  }

  return finalList;
}

async function fetchOpenMrsActiveDrugs() {
  const drugUrl = process.env.DrugUploadEMR || `${getOpenMrsBaseUrl()}/drug`;
  const drugs = [];
  let startIndex = 0;
  while (true) {
    const r = await omrsFetchJson(`${drugUrl}?v=default&limit=100&startIndex=${startIndex}`);
    if (r.statusCode !== 200) {
      throw new Error(`OpenMRS drug query returned HTTP ${r.statusCode}`);
    }
    const batch = (r.body && r.body.results) || [];
    drugs.push(...batch);
    if (batch.length < 100) break;
    startIndex += 100;
  }
  return drugs.filter(d => !d.retired);
}

async function getDrugCatalogComparison(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && catalogCache && (now - catalogCacheAt) < CACHE_TTL_MS) {
    return catalogCache;
  }

  const [daguRaw, omrsDrugs] = await Promise.all([
    fetchAllDaguCatalogItems(),
    fetchOpenMrsActiveDrugs()
  ]);

  const omrsByUuid = new Map();
  const omrsByName = new Map();
  for (const d of omrsDrugs) {
    omrsByUuid.set(d.uuid, d);
    const key = normalizeDrugName(d.name);
    if (!omrsByName.has(key)) omrsByName.set(key, d);
  }

  const matchedOmrsUuids = new Set();
  const daguItems = daguRaw.map(item => {
    const byUuid = item.itemUuid ? omrsByUuid.get(item.itemUuid) : null;
    const byName = !byUuid ? omrsByName.get(normalizeDrugName(item.productName)) : null;
    const matched = byUuid || byName || null;
    if (matched) matchedOmrsUuids.add(matched.uuid);
    return {
      itemUuid: item.itemUuid || '',
      productName: item.productName || '',
      genericName: item.genericName || '',
      strength: item.strength || '',
      dosage: item.dosage || '',
      unit: item.unit || '',
      itemType: item.itemType || 'Drug',
      inActiveDu: !!item.inActiveDu,
      inOpenMrs: !!matched,
      matchType: byUuid ? 'uuid' : (byName ? 'name' : 'missing'),
      openmrsDrugUuid: matched ? matched.uuid : null,
      openmrsDrugName: matched ? matched.name : null
    };
  });

  const openmrsOnly = omrsDrugs
    .filter(d => !matchedOmrsUuids.has(d.uuid))
    .map(d => ({
      uuid: d.uuid,
      name: d.name,
      strength: d.strength || '',
      dosageForm: (d.dosageForm && d.dosageForm.display) || '',
      conceptName: (d.concept && d.concept.display) || ''
    }));

  const syncedCount = daguItems.filter(i => i.inOpenMrs).length;
  const pendingSyncCount = daguItems.length - syncedCount;
  const supplyCount = daguItems.filter(i => i.itemType !== 'Drug').length;

  catalogCache = {
    success: true,
    updatedAt: new Date().toISOString(),
    summary: {
      daguCount: daguItems.length,
      drugCount: daguItems.length - supplyCount,
      supplyCount,
      openmrsCount: omrsDrugs.length,
      syncedCount,
      pendingSyncCount,
      notInDaguCount: openmrsOnly.length
    },
    daguItems,
    openmrsOnly
  };
  catalogCacheAt = now;
  return catalogCache;
}

async function getDaguCatalogIds(forceRefresh = false) {
  try {
    const cmp = await getDrugCatalogComparison(forceRefresh);
    const uuids = [];
    const names = [];
    for (const item of cmp.daguItems) {
      if (item.itemUuid) uuids.push(item.itemUuid);
      if (item.openmrsDrugUuid && item.openmrsDrugUuid !== item.itemUuid) {
        uuids.push(item.openmrsDrugUuid);
      }
      if (item.productName) names.push(normalizeDrugName(item.productName));
      if (item.openmrsDrugName) names.push(normalizeDrugName(item.openmrsDrugName));
    }
    return {
      success: true,
      daguLoaded: true,
      updatedAt: cmp.updatedAt,
      uuids: Array.from(new Set(uuids)),
      names: Array.from(new Set(names))
    };
  } catch (err) {
    winston.warn('Failed to load Dagu catalog IDs: ' + err.message);
    return {
      success: false,
      daguLoaded: false,
      error: err.message,
      uuids: [],
      names: []
    };
  }
}

function buildNameVariants(rawName) {
  const base = String(rawName || '').replace(/\s+/g, ' ').trim() || 'N/A';
  const set = new Set([base]);
  set.add(base.replace(/\+/g, '&'));
  set.add(base.replace(/&/g, '+'));
  set.add(base.replace(/\s*\+\s*/g, ' + '));
  set.add(base.replace(/\s*\+\s*/g, ' & '));
  set.add(base.replace(/\s*-\s*/g, '-'));
  set.add(base.replace(/\s*-\s*/g, ' - '));
  // OpenMRS concept search matches double-space legacy names too
  if (base.includes(' - ')) {
    set.add(base.replace(' - ', ' -  '));
  }
  return Array.from(set).filter(Boolean);
}

const conceptMemoryCache = new Map();

async function ensureOpenMrsConcept(rawName, conceptClass, conceptUrl, cache) {
  const variants = buildNameVariants(rawName);
  const cacheKeys = variants.map(v => `${conceptClass}:${v.toLowerCase()}`);
  for (const ck of cacheKeys) {
    if (cache.has(ck)) return cache.get(ck);
    if (conceptMemoryCache.has(ck)) {
      const hit = conceptMemoryCache.get(ck);
      cache.set(ck, hit);
      return hit;
    }
  }

  const primaryName = variants[0];
  const variantSetLower = new Set(variants.map(v => v.toLowerCase().replace(/\s+/g, ' ').trim()));
  const storeCache = (uuid) => {
    for (const ck of cacheKeys) {
      cache.set(ck, uuid);
      conceptMemoryCache.set(ck, uuid);
    }
    return uuid;
  };

  // 1. Single fast ?q= lookup first
  const r = await omrsFetchJson(`${conceptUrl}?q=${encodeURIComponent(primaryName)}&v=default&limit=25`);
  if (r.statusCode === 200 && r.body && Array.isArray(r.body.results)) {
    const exact = r.body.results.find(c => variantSetLower.has(String(c.display || '').toLowerCase().replace(/\s+/g, ' ').trim()));
    if (exact && exact.uuid) return storeCache(exact.uuid);
  }

  // If + exists, try & variant once before creating
  if (primaryName.includes('+')) {
    const alt = primaryName.replace(/\+/g, '&');
    const r2 = await omrsFetchJson(`${conceptUrl}?q=${encodeURIComponent(alt)}&v=default&limit=25`);
    if (r2.statusCode === 200 && r2.body && Array.isArray(r2.body.results)) {
      const exact2 = r2.body.results.find(c => variantSetLower.has(String(c.display || '').toLowerCase().replace(/\s+/g, ' ').trim()));
      if (exact2 && exact2.uuid) return storeCache(exact2.uuid);
    }
  }

  // 2. Create new concept cleanly in OpenMRS
  const created = await omrsFetchJson(conceptUrl, {
    method: 'POST',
    body: JSON.stringify({
      conceptClass: conceptClass,
      datatype: 'N/A',
      names: [{
        name: primaryName,
        locale: 'en',
        localePreferred: true,
        conceptNameType: 'FULLY_SPECIFIED'
      }]
    })
  });
  if ((created.statusCode === 201 || created.statusCode === 200) && created.body && created.body.uuid) {
    return storeCache(created.body.uuid);
  }

  // 3. Duplicate name fallback lookup (e.g. non-indexed synonym or trailing-space duplicate)
  const errStr = JSON.stringify(created.body || '');
  if (errStr.toLowerCase().includes('duplicate')) {
    const tokens = primaryName.replace(/[()+,]/g, ' ').trim().split(/\s+/).filter(Boolean);
    const broadQ = tokens.slice(0, 2).join(' ') || tokens[0] || primaryName;
    const rq = await omrsFetchJson(`${conceptUrl}?q=${encodeURIComponent(broadQ)}&v=default&limit=100`);
    if (rq.statusCode === 200 && rq.body && Array.isArray(rq.body.results)) {
      const match = rq.body.results.find(c => {
        const disp = String(c.display || '').toLowerCase().replace(/\s+/g, ' ').trim();
        return variantSetLower.has(disp) || disp.replace(/\s*-\s*/g, '-') === primaryName.toLowerCase().replace(/\s*-\s*/g, '-');
      });
      if (match && match.uuid) return storeCache(match.uuid);
    }
    const rn = await omrsFetchJson(`${conceptUrl}?name=${encodeURIComponent(primaryName)}&v=default`);
    if (rn.statusCode === 200 && rn.body && Array.isArray(rn.body.results) && rn.body.results[0]) {
      return storeCache(rn.body.results[0].uuid);
    }
  }

  throw new Error(`Concept resolution failed for "${primaryName}" (${conceptClass}): HTTP ${created.statusCode} ${errStr.slice(0, 180)}`);
}

module.exports.getDrugCatalogComparison = getDrugCatalogComparison;
module.exports.getDaguCatalogIds = getDaguCatalogIds;

module.exports.drugSync = async (targetItemUuid = null) => {
  if (syncInProgress && !targetItemUuid) {
    return {
      success: true,
      skipped: true,
      message: 'Drug & supply sync already in progress'
    };
  }
  syncInProgress = true;
  winston.info('Connection established to sync Dagu Drugs & Supplies to OpenMRS...');

  try {
    const model = await fetchAllDaguCatalogItems();
    const drugUploadURL = process.env.DrugUploadEMR || `${getOpenMrsBaseUrl()}/drug`;
    const conceptUploadURL = process.env.ConceptUploadEMR || `${getOpenMrsBaseUrl()}/concept`;

    const candidates = targetItemUuid
      ? model.filter(m => m.itemUuid === targetItemUuid)
      : model;

    let existingDrugs = [];
    try {
      existingDrugs = await fetchOpenMrsActiveDrugs();
    } catch (e) {
      winston.warn('Failed to fetch OpenMRS active drugs: ' + e.message);
    }

    const existingUuids = new Set(existingDrugs.map(d => d.uuid));
    let alreadyInOpenMrs = 0;
    const toCreate = [];

    for (const item of candidates) {
      if (item.itemUuid && existingUuids.has(item.itemUuid)) {
        alreadyInOpenMrs++;
      } else {
        toCreate.push(item);
      }
    }

    if (toCreate.length === 0) {
      catalogCache = null;
      return {
        success: true,
        added: 0,
        alreadyInOpenMrs,
        failed: 0,
        totalDagu: model.length,
        details: [],
        message: 'All Dagu drugs & supplies already synced in OpenMRS'
      };
    }

    const conceptCache = new Map();
    let added = 0;
    let failed = 0;
    const details = [];

    for (const item of toCreate) {
      const drugName = formatOpenMrsDrugName(item.productName);
      try {
        const dosageLabel = item.dosage || 'N/A';
        const dosageConceptUuid = await ensureOpenMrsConcept(dosageLabel, 'Misc', conceptUploadURL, conceptCache);
        const genericConceptUuid = await ensureOpenMrsConcept(item.genericName || drugName, 'Drug', conceptUploadURL, conceptCache);

        const drugPayload = {
          uuid: item.itemUuid,
          name: drugName,
          concept: genericConceptUuid,
          dosageForm: dosageConceptUuid,
          combination: false,
          description: item.itemType === 'Supply / Consumable' ? 'Medical Supply (Dagu)' : ''
        };

        const responseDrug = await omrsFetchJson(drugUploadURL, {
          method: 'POST',
          body: JSON.stringify(drugPayload)
        });

        if (responseDrug.statusCode === 201 || responseDrug.statusCode === 200) {
          added++;
          existingUuids.add(item.itemUuid);
          details.push({ name: drugName, uuid: item.itemUuid, itemType: item.itemType, status: 'added' });
        } else {
          const errObj = responseDrug.body && responseDrug.body.error;
          const errMsg = (errObj && (
            (errObj.fieldErrors && JSON.stringify(errObj.fieldErrors)) ||
            errObj.message
          )) || `HTTP ${responseDrug.statusCode}`;
          if (String(errMsg).toLowerCase().includes('already') || String(errMsg).toLowerCase().includes('duplicate')) {
            alreadyInOpenMrs++;
            details.push({ name: drugName, uuid: item.itemUuid, itemType: item.itemType, status: 'exists' });
          } else {
            failed++;
            details.push({ name: drugName, uuid: item.itemUuid, itemType: item.itemType, status: 'failed', error: errMsg });
            winston.warn(`Drug sync failed for ${drugName}: ${errMsg}`);
          }
        }
      } catch (err) {
        failed++;
        details.push({ name: drugName, uuid: item.itemUuid, itemType: item.itemType, status: 'failed', error: err.message });
        winston.warn(`Drug sync error for ${drugName}: ${err.message}`);
      }
    }

    catalogCache = null;
    syncLogger.addEvent(
      'drugSync',
      failed > 0 ? 'warning' : 'success',
      `Drug & Supply Sync complete: Added ${added}, Already synced ${alreadyInOpenMrs}, Failed ${failed} (of ${candidates.length})`,
      failed > 0 ? details.filter(d => d.status === 'failed').slice(0, 10) : null
    );

    return {
      success: true,
      added,
      alreadyInOpenMrs,
      failed,
      totalDagu: model.length,
      details
    };
  } catch (error) {
    winston.error('Failed to sync drug catalog: ' + error.message);
    syncLogger.addEvent('drugSync', 'error', 'Drug & Supply Sync failed: ' + error.message);
    throw error;
  } finally {
    syncInProgress = false;
  }
};
