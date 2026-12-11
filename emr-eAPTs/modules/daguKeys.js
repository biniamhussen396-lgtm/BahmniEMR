'use strict'
/**
 * Dagu looks up every EMR value (payment type, patient type, frequency, route,
 * diagnosis) in its mapping.* tables by emr_rowguid using SingleAsync: the lookup
 * fails - and SavePrescription crashes - unless EXACTLY ONE row matches.
 *
 * resolveKey() returns a key that has exactly one correct row:
 *   1. the Dagu rowguid itself, if it has exactly one row pointing at the right Dagu id;
 *   2. otherwise a stable eAPTs-owned key (derived from the rowguid). If that key has
 *      no row yet, ONE row is created through Dagu's own /api/Patient/*Mapping API.
 * Existing rows are only read, never changed or deleted. Nothing is ever pushed twice.
 */
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const winston = require('winston')
const { Pool } = require('pg')
const eapts = require('./eapts')
const daguClient = require('./daguClient')

const pool = new Pool({
  host: process.env.DAGU_DB_HOST || 'host.docker.internal',
  port: parseInt(process.env.DAGU_DB_PORT || '5432'),
  database: process.env.DAGU_DB_NAME || 'eapts_dev',
  user: process.env.DAGU_DB_USER || 'postgres',
  password: process.env.DAGU_DB_PASSWORD || '6h5Q4W4gPC',
  max: 3,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000
})

const CATEGORIES = {
  payment: { table: 'payment_type', endpoint: 'PaymentTypeMapping', idField: 'paymentTypeId', uuidField: 'paymentTypeRowguid', cfg: 'paymentTypes' },
  patientType: { table: 'patient_type', endpoint: 'PatientTypeMapping', idField: 'patientTypeId', uuidField: 'patientTypeRowguid', cfg: 'patientTypes' },
  frequency: { table: 'frequency_type', endpoint: 'FrequencyTypeMapping', idField: 'frequencyTypeId', uuidField: 'frequencyTypeRowguid', cfg: 'frequencyTypes' },
  administration: { table: 'administration', endpoint: 'AdministrationMapping', idField: 'administrationId', uuidField: 'administrationRowguid', cfg: 'administrations' },
  diagnosis: { table: 'diagnosis_type', endpoint: 'DiagnosisTypeMapping', idField: 'diagnosisTypeId', uuidField: 'diagnosisTypeRowguid', cfg: 'diagnosisTypes' }
}
// mappingSync category names -> ours
const CFG_TO_CAT = { paymentTypes: 'payment', patientTypes: 'patientType', frequencyTypes: 'frequency', administrations: 'administration', diagnosisTypes: 'diagnosis' }

const CACHE_FILE = require('./envFile').file('dagu-key-cache.json')
const CACHE_TTL_MS = 6 * 3600 * 1000
let cache = {}
try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')) } catch (e) { cache = {} }
function saveCache() { try { fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2)) } catch (e) {} }

const columnsCache = {}
async function columns(cat) {
  if (columnsCache[cat]) return columnsCache[cat]
  const t = CATEGORIES[cat].table
  const r = await pool.query("select column_name from information_schema.columns where table_schema='mapping' and table_name=$1", [t])
  const names = r.rows.map(x => x.column_name)
  const idCol = names.find(n => n === t + '_id') || names.find(n => /_id$/.test(n) && !/^(created_by|modified_by)$/.test(n))
  const rgCol = names.find(n => n === t + '_rowguid') || names.find(n => /_rowguid$/.test(n) && n !== 'emr_rowguid')
  if (!idCol || !rgCol) throw new Error('mapping.' + t + ' columns not recognised: ' + names.join(','))
  columnsCache[cat] = { idCol, rgCol }
  return columnsCache[cat]
}

function derivedKey(cat, daguRowguid, n) {
  const h = crypto.createHash('sha1').update(`eapts-key-v${n}:${cat}:${String(daguRowguid).toLowerCase()}`).digest('hex')
  // RFC 4122 v5-shaped UUID
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

async function rowsFor(cat, key) {
  const { idCol } = await columns(cat)
  const r = await pool.query(`select "${idCol}" as id from mapping."${CATEGORIES[cat].table}" where lower(emr_rowguid::text) = lower($1) limit 2`, [key])
  return r.rows
}

/** Number of mapping rows for a key (0, 1 or 2 meaning "2 or more"). Used by mappingSync. */
async function countKey(cfgCategory, key) {
  const cat = CFG_TO_CAT[cfgCategory] || cfgCategory
  return (await rowsFor(cat, key)).length
}

async function daguIdFor(cat, daguRowguid) {
  const { idCol, rgCol } = await columns(cat)
  const r = await pool.query(`select "${idCol}" as id from mapping."${CATEGORIES[cat].table}" where lower("${rgCol}"::text) = lower($1) limit 1`, [daguRowguid])
  if (r.rows.length) return Number(r.rows[0].id)
  try {
    const cfg = JSON.parse(fs.readFileSync(require('./envFile').file('prescription-mapping.json'), 'utf8'))
    for (const m of Object.values(cfg[CATEGORIES[cat].cfg] || {})) if (m && String(m.daguRowguid).toLowerCase() === String(daguRowguid).toLowerCase()) return Number(m.daguId)
    for (const m of ((cfg.daguCatalog || {})[CATEGORIES[cat].cfg] || [])) if (m && String(m.rowguid).toLowerCase() === String(daguRowguid).toLowerCase()) return Number(m.id)
  } catch (e) {}
  if (cat === 'diagnosis') {
    try { const id = await require('./diagnoses').daguIdForRowguid(daguRowguid); if (id) return Number(id) } catch (e) {}
  }
  return null
}

async function pushRow(cat, key, daguId, daguRowguid) {
  const c = CATEGORIES[cat]
  const base = (daguClient.getConfig().apiUrl || process.env.DaguApiUrl || 'http://host.docker.internal:5133').replace(/\/+$/, '')
  const resp = await eapts.post(`${base}/api/Patient/${c.endpoint}`, {
    [c.idField]: daguId, [c.uuidField]: daguRowguid, emrRowguid: key, isActive: true
  })
  if (resp.statusCode !== 200) throw new Error(`${c.endpoint} HTTP ${resp.statusCode}`)
}

const inflight = {}
/**
 * Returns a key Dagu resolves to exactly one row for this Dagu rowguid, or throws
 * (the caller then holds the prescription instead of letting Dagu crash).
 */
async function resolveKey(cat, daguRowguid) {
  if (!daguRowguid) return daguRowguid
  const ck = cat + ':' + String(daguRowguid).toLowerCase()
  const hit = cache[ck]
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.key
  if (inflight[ck]) return inflight[ck]
  inflight[ck] = (async () => {
    const daguId = await daguIdFor(cat, daguRowguid)
    const candidates = [daguRowguid, derivedKey(cat, daguRowguid, 1), derivedKey(cat, daguRowguid, 2), derivedKey(cat, daguRowguid, 3)]
    for (const key of candidates) {
      let rows = await rowsFor(cat, key)
      if (rows.length === 0) {
        if (!daguId) continue
        await pushRow(cat, key, daguId, daguRowguid)
        rows = await rowsFor(cat, key)
        winston.info(`[dagu-keys] created 1 ${cat} mapping row for ${daguRowguid} as key ${key}`)
      }
      if (rows.length === 1 && (!daguId || Number(rows[0].id) === daguId)) {
        cache[ck] = { key, at: Date.now() }
        saveCache()
        if (key !== daguRowguid) winston.info(`[dagu-keys] ${cat} ${daguRowguid} -> using key ${key} (original key is duplicated in Dagu)`)
        return key
      }
    }
    throw new Error(`No usable Dagu ${cat} mapping for ${daguRowguid}`)
  })()
  try { return await inflight[ck] } finally { delete inflight[ck] }
}

module.exports = { resolveKey, countKey, derivedKey, pool }
