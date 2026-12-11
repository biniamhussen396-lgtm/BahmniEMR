'use strict'
/**
 * Dagu Mappings API: one place to see and change every OpenMRS -> Dagu mapping eAPTs uses.
 * Mounted at /eapts/dagu-mappings (and /dagu-mappings).
 *
 *   GET  /types                       tabs with counts
 *   GET  /:type                       { rows, options, openmrsOptions, ... }
 *   GET  /:type/search?side=dagu|openmrs&q=   search large lists (drugs, diagnoses, concepts)
 *   POST /:type        { key, emrName, daguRowguid | daguId | value }   add or change one mapping
 *   POST /:type/remove { key }                                          remove one mapping
 *
 * Every write first copies the mapping file to mapping-backups/ and is logged in the eAPTs log.
 * Dagu is only read here (lists, names), except the mapping rows Dagu itself needs, which
 * mappingSync / daguKeys create through Dagu's own Mapping API as before.
 */
const express = require('express')
const fs = require('fs')
const path = require('path')
const winston = require('winston')

const router = express.Router()
let envFile
try { envFile = require('../modules/envFile') } catch (e) { envFile = { file: (n) => path.join(__dirname, '..', n) } }
const F = {
  presc: envFile.file('prescription-mapping.json'),
  location: envFile.file('location-mapping.json'),
  items: envFile.file('item-unit-mapping.json'),
  sponsors: envFile.file('sponsor-mapping.json')
}
const BACKUP_DIR = path.join(path.dirname(F.presc), 'mapping-backups')
const OPENMRS = 'http://openmrs:8080/openmrs/ws/rest/v1'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PRESC_TYPES = {
  paymentTypes: { label: 'Payment types', icon: 'fa-credit-card', openmrs: 'concept' },
  patientTypes: { label: 'Patient types', icon: 'fa-user', openmrs: 'concept' },
  frequencyTypes: { label: 'Frequencies', icon: 'fa-clock-o', openmrs: 'frequency' },
  administrations: { label: 'Routes', icon: 'fa-share', openmrs: 'concept' },
  diagnosisTypes: { label: 'Diagnoses (coded)', icon: 'fa-stethoscope', openmrs: 'concept' }
}
const TYPES = [
  { key: 'dispensingUnits', label: 'Dispensing units', icon: 'fa-hospital-o', help: 'OpenMRS dispensing location name -> Dagu dispensing unit (institution). "Default" is used when nothing matches.' },
  { key: 'loginRules', label: 'Login location rules', icon: 'fa-sign-in', help: 'If the OpenMRS login location contains one of the keywords, the prescription goes to this dispensing unit.' },
  { key: 'drugs', label: 'Drugs & supplies', icon: 'fa-medkit', help: 'OpenMRS drug -> Dagu item unit. "Mapped" rows translate drugs whose OpenMRS id differs from Dagu. "Linked directly" rows have the same id in both systems and need no mapping; they are shown with their OpenMRS status.' },
  { key: 'sponsors', label: 'Sponsors', icon: 'fa-handshake-o', help: 'OpenMRS credit company -> Dagu sponsor. "Default" is used for credit patients with no mapped company.' },
  { key: 'paymentTypes', label: 'Payment types', icon: 'fa-credit-card', help: 'OpenMRS payment method concept -> Dagu payment type.' },
  { key: 'patientTypes', label: 'Patient types', icon: 'fa-user', help: 'OpenMRS patient type -> Dagu patient type.' },
  { key: 'frequencyTypes', label: 'Frequencies', icon: 'fa-clock-o', help: 'OpenMRS order frequency -> Dagu frequency.' },
  { key: 'administrations', label: 'Routes', icon: 'fa-share', help: 'OpenMRS route concept -> Dagu administration route.' },
  { key: 'diagnosisTypes', label: 'Diagnoses (coded)', icon: 'fa-stethoscope', help: 'OpenMRS coded diagnosis concept -> Dagu diagnosis. Coded diagnoses not listed here are matched by exact name.' },
  { key: 'diagnosisNames', label: 'Diagnoses (typed text)', icon: 'fa-pencil', help: 'Free-text diagnosis or abbreviation as doctors type it (e.g. "AD") -> Dagu diagnosis. Case and punctuation are ignored.' }
]

// ---------- helpers ----------
function readJson(file, dflt) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return dflt } }
function backup(file) {
  try {
    if (!fs.existsSync(file)) return
    fs.mkdirSync(BACKUP_DIR, { recursive: true })
    const base = path.basename(file)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    fs.copyFileSync(file, path.join(BACKUP_DIR, base + '.' + stamp))
    const old = fs.readdirSync(BACKUP_DIR).filter(f => f.startsWith(base + '.')).sort()
    for (const f of old.slice(0, Math.max(0, old.length - 50))) fs.unlinkSync(path.join(BACKUP_DIR, f))
  } catch (e) { winston.warn('[dagu-mappings] backup of ' + file + ' failed: ' + e.message) }
}
function writeJson(file, obj) {
  backup(file)
  const tmp = file + '.new'
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2))
  fs.renameSync(tmp, file)
}
function log(msg) {
  winston.info('[dagu-mappings] ' + msg)
  try { require('../modules/syncLogger').addEvent('mapping', 'success', msg) } catch (e) {}
}
const normText = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const cache = {}
async function cached(key, ttlMs, fn) {
  const c = cache[key]
  if (c && Date.now() - c.at < ttlMs) return c.v
  const v = await fn()
  cache[key] = { at: Date.now(), v }
  return v
}
function body(r) { return typeof r.body === 'string' ? JSON.parse(r.body) : r.body }
async function omrs(p) {
  const r = await require('../modules/emr').get(OPENMRS + p)
  if (r.statusCode !== 200) throw new Error('OpenMRS HTTP ' + r.statusCode)
  return body(r)
}
function daguBase() {
  const cfg = require('../modules/daguClient').getConfig()
  return (cfg.apiUrl || process.env.DaguApiUrl || 'http://host.docker.internal:5133').replace(/\/api\/Patient\/EMRPrescription.*$/, '').replace(/\/+$/, '')
}
async function daguGet(p) {
  const r = await require('../modules/eapts').get(daguBase() + p)
  if (r.statusCode !== 200) throw new Error('Dagu HTTP ' + r.statusCode)
  const b = body(r)
  return Array.isArray(b) ? b : (b && (b.model || b.data)) || []
}
const safe = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch(e => {
  winston.warn('[dagu-mappings] ' + req.method + ' ' + req.originalUrl + ': ' + e.message)
  res.status(e.status || 500).json({ success: false, error: e.message })
})
function bad(msg) { const e = new Error(msg); e.status = 400; return e }

// ---------- Dagu lists ----------
const daguInstitutions = () => cached('inst', 10 * 60000, async () => {
  const all = await daguGet('/api/Institution')
  const loc = readJson(F.location, {})
  const mapped = new Set(Object.values(loc.locationInstitutionMap || {}).concat(loc.defaultInstitutionId || []).map(x => String(x).toLowerCase()))
  let list = all.filter(i => i.institutionTypeId === 168 || mapped.has(String(i.rowguid).toLowerCase()))
  if (!list.length) list = all.filter(i => i.parentInstitutionId != null)
  if (!list.length) list = all
  return list.map(i => ({ id: i.id, rowguid: String(i.rowguid).toLowerCase(), name: i.name }))
})
const daguSponsors = () => cached('spons', 5 * 60000, async () => {
  const r = await require('../modules/daguClient').getPatientSponsors()
  const b = r.body || {}
  const list = Array.isArray(b) ? b : (b.model || b.data || [])
  return list.filter(s => s.isActive !== false).map(s => ({ id: s.id, name: s.name, rowguid: s.rowguid }))
})
async function daguDiagnoses() {
  return (await require('../modules/diagnoses').allDaguDiagnoses()).filter(d => d.active).map(d => ({ id: d.id, rowguid: d.rowguid, name: d.name }))
}
// Dagu item units, read from Dagu's database (there is no list API for them).
async function daguItemUnits(where, args, limit) {
  const pool = require('../modules/daguKeys').pool
  const r = await pool.query(`
    select iu.id, lower(iu.rowguid::text) rowguid,
           concat_ws(' ', p.name, st.name, d.name) as name, u.name as unit
    from item.item_unit iu join item.item i on i.id = iu.item_id join item.product p on p.id = i.product_id
    left join item.strength st on st.id = i.strength_id left join item.dosage d on d.id = i.dosage_id
    left join item.unit u on u.id = iu.unit_id
    where ${where} order by p.name limit ${limit || 60}`, args)
  return r.rows.map(x => ({ id: x.id, rowguid: x.rowguid, name: x.name + (x.unit ? ' [' + x.unit + ']' : '') }))
}

// Dagu item units from Dagu's API (works when the database link is down), cached 10 min.
const daguItemUnitsApi = () => cached('iuApi', 10 * 60000, async () =>
  (await daguGet('/api/Patient/ItemUnit')).map(x => ({
    id: x.itemUnitId, rowguid: String(x.itemUnitRowguid || '').toLowerCase(),
    name: (x.itemName || '') + (x.unitName ? ' [' + x.unitName + ']' : '')
  })).filter(x => x.rowguid))
async function searchItemUnits(q, fallback) {
  try {
    const words = normText(q).split(' ').filter(Boolean)
    return (await daguItemUnitsApi()).filter(x => { const n = normText(x.name); return words.every(w => n.includes(w)) }).slice(0, 60)
  } catch (e) { return fallback() }
}

// ---------- OpenMRS lists ----------
const omrsDispensingLocations = () => cached('omrsLoc', 10 * 60000, async () =>
  ((await omrs('/location?tag=Drug+dispensing+unit&v=default&limit=100')).results || []).map(l => ({ uuid: l.uuid, name: l.display })))
const omrsFrequencies = () => cached('omrsFreq', 10 * 60000, async () =>
  ((await omrs('/orderfrequency?v=default&limit=100')).results || []).map(f => ({ uuid: f.uuid, name: f.display })))
const omrsCreditCompanies = () => cached('omrsCC', 10 * 60000, async () => {
  const at = ((await omrs('/personattributetype?q=CreditCompany&v=full')).results || []).find(a => a.display === 'CreditCompany' || a.name === 'CreditCompany')
  if (!at || !at.concept) return []
  const c = await omrs('/concept/' + (at.concept.uuid || at.concept) + '?v=full')
  return ((c.answers && c.answers.length ? c.answers : c.setMembers) || []).map(a => ({ uuid: a.uuid, name: a.display }))
})


// All OpenMRS drugs: uuid -> { name, retired }. Two passes (all, then active only) because the
// default representation has no "retired" field. Cached 10 min.
async function omrsDrugPages(extra) {
  const out = new Map()
  for (let start = 0; start < 50000; start += 100) {
    const r = await omrs('/drug?v=default&limit=100&startIndex=' + start + extra)
    const list = r.results || []
    for (const d of list) out.set(String(d.uuid).toLowerCase(), d.name || d.display || '')
    if (list.length < 100) break
  }
  return out
}
const omrsDrugs = () => cached('omrsDrugs', 10 * 60000, async () => {
  const all = await omrsDrugPages('&includeAll=true')
  const active = await omrsDrugPages('')
  const out = new Map()
  for (const [g, name] of all) out.set(g, { name, retired: !active.has(g) })
  return out
})

// ---------- per-type read ----------
async function readType(type) {
  if (type === 'dispensingUnits') {
    const loc = readJson(F.location, {})
    const inst = await daguInstitutions().catch(() => [])
    const byG = new Map(inst.map(i => [i.rowguid, i]))
    const rows = Object.entries(loc.locationInstitutionMap || {}).map(([name, g]) => {
      const i = byG.get(String(g).toLowerCase())
      return { key: name, emrName: name, daguRowguid: g, daguName: i ? i.name : null, daguId: i ? i.id : null }
    })
    const d = byG.get(String(loc.defaultInstitutionId || '').toLowerCase())
    rows.unshift({ key: '__default__', emrName: 'Default (no location matched)', daguRowguid: loc.defaultInstitutionId || '', daguName: d ? d.name : null, daguId: d ? d.id : null, isDefault: true })
    return { rows, options: inst, openmrsOptions: await omrsDispensingLocations().catch(() => []), openmrsKey: 'name' }
  }
  if (type === 'loginRules') {
    const loc = readJson(F.location, {})
    const rows = (loc.loginLocationMapping || []).map(r => ({ key: (r.keywords || []).join(', '), emrName: (r.keywords || []).join(', '), daguName: r.dispUnit, value: r.dispUnit }))
    const options = Object.keys(loc.locationInstitutionMap || {}).map(n => ({ rowguid: n, name: n }))
    return { rows, options, freeTextKey: true }
  }
  if (type === 'drugs') {
    const m = readJson(F.items, {})
    const keys = Object.keys(m)
    const notes = []
    let units = []
    try { units = await daguItemUnitsApi() } catch (e) { notes.push('Dagu item list could not be read from the API (' + e.message + ')') }
    let names = new Map(units.map(x => [x.rowguid, x]))
    const gs = [...new Set(keys.map(k => String(m[k].daguRowguid).toLowerCase()))]
    // Mapped targets that are not in this facility's item list: look them up in Dagu's database.
    const notListed = gs.filter(g => !names.has(g))
    let dbChecked = !notListed.length
    if (notListed.length) {
      try {
        const list = await cached('itemNames:' + notListed.join(',').length + ':' + notListed.length, 10 * 60000, () => daguItemUnits('lower(iu.rowguid::text) = any($1::text[])', [notListed], 5000))
        for (const x of list) names.set(x.rowguid, x)
        dbChecked = true
      } catch (e) { notes.push(notListed.length + ' mapped Dagu items are outside this facility\'s item list and Dagu\'s database is not reachable now (' + e.message + '), so their names are not shown') }
    }
    let drugs = null
    try { drugs = await omrsDrugs() } catch (e) { notes.push('OpenMRS drug list could not be read (' + e.message + ')') }
    const rows = keys.map(k => {
      const x = names.get(String(m[k].daguRowguid).toLowerCase())
      return { key: k, emrName: m[k].drugName || '', daguRowguid: m[k].daguRowguid, daguName: x ? x.name : null, daguId: x ? x.id : null, updatedAt: m[k].updatedAt, unverified: !x && !dbChecked }
    }).sort((a, b) => a.emrName.localeCompare(b.emrName))
    // Items linked directly: the OpenMRS drug uuid is the Dagu item unit rowguid, so no mapping is needed.
    const mappedKeys = new Set(keys.map(k => k.toLowerCase()))
    const direct = units.filter(u => !mappedKeys.has(u.rowguid)).map(u => {
      const d = drugs && drugs.get(u.rowguid)
      return {
        key: u.rowguid, emrName: d ? d.name : '', daguRowguid: u.rowguid, daguName: u.name, daguId: u.id, direct: true,
        omrsStatus: !drugs ? 'unknown' : !d ? 'missing' : d.retired ? 'retired' : 'active'
      }
    }).sort((a, b) => (a.emrName || a.daguName).localeCompare(b.emrName || b.daguName))
    const cnt = (f) => direct.filter(f).length
    const summary = {
      mapped: rows.length, direct: direct.length,
      directActive: cnt(r => r.omrsStatus === 'active'), directRetired: cnt(r => r.omrsStatus === 'retired'), directMissing: cnt(r => r.omrsStatus === 'missing'),
      problems: rows.filter(r => !r.daguName && !r.unverified).length + cnt(r => r.omrsStatus === 'retired' || r.omrsStatus === 'missing')
    }
    return { rows: rows.concat(direct), summary, searchDagu: true, searchOpenmrs: true, note: notes.join('; ') || null }
  }
  if (type === 'sponsors') {
    const m = readJson(F.sponsors, {})
    const sp = await daguSponsors().catch(() => [])
    const byId = new Map(sp.map(s => [Number(s.id), s]))
    const rows = Object.entries(m).map(([k, v]) => {
      const s = byId.get(Number(v.daguSponsorId))
      return { key: k, emrName: k === '__default__' ? 'Default (credit company not mapped)' : (v.openmrsName || k), daguId: v.daguSponsorId, daguName: v.daguSponsorName, daguMissing: sp.length > 0 && !s, isDefault: k === '__default__', updatedAt: v.updatedAt }
    }).sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0) || a.emrName.localeCompare(b.emrName))
    const cc = await omrsCreditCompanies().catch(() => [])
    const unmapped = cc.filter(c => !m[c.uuid])
    return { rows, options: sp.map(s => ({ id: s.id, rowguid: String(s.id), name: s.name })), openmrsOptions: cc, unmappedOpenmrs: unmapped, idTarget: true }
  }
  if (PRESC_TYPES[type]) {
    const cfg = readJson(F.presc, {})
    const rows = Object.entries(cfg[type] || {}).map(([k, v]) => ({ key: k, emrName: v.emrName || '', daguRowguid: v.daguRowguid, daguId: v.daguId, daguName: v.daguName || '' }))
      .sort((a, b) => a.emrName.localeCompare(b.emrName))
    const out = { rows }
    if (type === 'diagnosisTypes') { out.searchDagu = true; out.searchOpenmrs = true }
    else out.options = ((cfg.daguCatalog || {})[type] || []).map(o => ({ id: o.id, rowguid: String(o.rowguid).toLowerCase(), name: o.name + (o.code ? ' (' + o.code + ')' : '') }))
    if (type === 'frequencyTypes') out.openmrsOptions = await omrsFrequencies().catch(() => [])
    else if (type !== 'diagnosisTypes') out.searchOpenmrs = true
    return out
  }
  if (type === 'diagnosisNames') {
    const cfg = readJson(F.presc, {})
    const rows = Object.entries(cfg.diagnosisNames || {}).map(([k, v]) => ({ key: k, emrName: v.emrName || k, daguRowguid: v.daguRowguid, daguId: v.daguId, daguName: v.daguName }))
      .sort((a, b) => a.emrName.localeCompare(b.emrName))
    return { rows, searchDagu: true, freeTextKey: true }
  }
  throw bad('unknown mapping type ' + type)
}

// ---------- per-type write ----------
async function saveType(type, b) {
  const key = String(b.key || '').trim()
  if (!key) throw bad('the OpenMRS side is required')
  if (type === 'dispensingUnits') {
    const g = String(b.daguRowguid || '').toLowerCase()
    const inst = await daguInstitutions()
    const i = inst.find(x => x.rowguid === g)
    if (!i) throw bad('choose a Dagu dispensing unit')
    const loc = readJson(F.location, {})
    if (key === '__default__') loc.defaultInstitutionId = i.rowguid
    else { loc.locationInstitutionMap = loc.locationInstitutionMap || {}; loc.locationInstitutionMap[key] = i.rowguid }
    writeJson(F.location, loc)
    return (key === '__default__' ? 'Default dispensing unit' : key) + ' -> ' + i.name
  }
  if (type === 'loginRules') {
    const loc = readJson(F.location, {})
    const unit = String(b.value || b.daguRowguid || '').trim()
    if (!(loc.locationInstitutionMap || {})[unit]) throw bad('choose a dispensing unit that is mapped on the Dispensing units tab')
    const keywords = key.split(',').map(s => s.trim()).filter(Boolean)
    loc.loginLocationMapping = loc.loginLocationMapping || []
    const oldKey = String(b.originalKey || key)
    const idx = loc.loginLocationMapping.findIndex(r => (r.keywords || []).join(', ') === oldKey)
    const rule = { keywords, dispUnit: unit }
    if (idx >= 0) loc.loginLocationMapping[idx] = rule; else loc.loginLocationMapping.push(rule)
    writeJson(F.location, loc)
    return 'Login rule [' + keywords.join(', ') + '] -> ' + unit
  }
  if (type === 'drugs') {
    if (!UUID_RE.test(key)) throw bad('the OpenMRS drug id must be a uuid')
    const r = await require('../modules/itemUnitMapping').set(key, String(b.daguRowguid || ''), String(b.emrName || ''))
    return 'Drug ' + (b.emrName || key) + ' -> Dagu item unit ' + r.daguRowguid
  }
  if (type === 'sponsors') {
    const sp = await daguSponsors()
    const s = sp.find(x => Number(x.id) === Number(b.daguId || b.daguRowguid))
    if (!s) throw bad('choose a Dagu sponsor')
    const m = readJson(F.sponsors, {})
    let name = key === '__default__' ? 'Default for unmapped credit companies' : String(b.emrName || '')
    if (!name) { const c = (await omrsCreditCompanies().catch(() => [])).find(x => x.uuid === key); name = c ? c.name : key }
    m[key] = { openmrsName: name, daguSponsorId: s.id, daguSponsorName: s.name, isManual: true, updatedAt: new Date().toISOString() }
    writeJson(F.sponsors, m)
    return 'Sponsor ' + name + ' -> ' + s.name
  }
  if (PRESC_TYPES[type] || type === 'diagnosisNames') {
    const cfg = readJson(F.presc, {})
    const g = String(b.daguRowguid || '').toLowerCase()
    let target = null
    if (type === 'diagnosisTypes' || type === 'diagnosisNames') {
      const d = (await daguDiagnoses()).find(x => x.rowguid === g)
      if (d) target = { id: d.id, rowguid: d.rowguid, name: d.name }
    } else {
      const o = ((cfg.daguCatalog || {})[type] || []).find(x => String(x.rowguid).toLowerCase() === g)
      if (o) target = { id: o.id, rowguid: String(o.rowguid).toLowerCase(), name: o.name }
    }
    if (!target) throw bad('choose a Dagu value')
    let mapKey = key
    if (type === 'diagnosisNames') mapKey = normText(key)
    else if (!UUID_RE.test(key)) throw bad('the OpenMRS side must be a concept/frequency uuid (pick it from the list)')
    if (!mapKey) throw bad('type the diagnosis text')
    cfg[type] = cfg[type] || {}
    cfg[type][mapKey] = { emrName: String(b.emrName || key).trim(), daguId: target.id, daguRowguid: target.rowguid, daguName: target.name }
    if (b.originalKey && b.originalKey !== mapKey) delete cfg[type][b.originalKey]
    writeJson(F.presc, cfg)
    if (PRESC_TYPES[type]) {
      // Dagu needs a mapping row for the value too; create it now (same as the old Mappings page).
      require('../services/mappingSync').syncMappingsToDagu(false).catch(e => winston.warn('[dagu-mappings] push to Dagu: ' + e.message))
    }
    return PRESC_TYPES[type] ? PRESC_TYPES[type].label + ': ' + (b.emrName || key) + ' -> ' + target.name : 'Typed diagnosis "' + (b.emrName || key) + '" -> ' + target.name
  }
  throw bad('unknown mapping type ' + type)
}

async function removeType(type, key) {
  if (!key) throw bad('key is required')
  if (type === 'dispensingUnits') {
    if (key === '__default__') throw bad('the default dispensing unit can be changed but not removed')
    const loc = readJson(F.location, {})
    if (!(loc.locationInstitutionMap || {})[key]) return 0
    delete loc.locationInstitutionMap[key]; writeJson(F.location, loc); return 1
  }
  if (type === 'loginRules') {
    const loc = readJson(F.location, {})
    const before = (loc.loginLocationMapping || []).length
    loc.loginLocationMapping = (loc.loginLocationMapping || []).filter(r => (r.keywords || []).join(', ') !== key)
    if (loc.loginLocationMapping.length === before) return 0
    writeJson(F.location, loc); return 1
  }
  if (type === 'drugs') {
    const m = readJson(F.items, {})
    if (!m[key]) return 0
    delete m[key]; writeJson(F.items, m); return 1
  }
  if (type === 'sponsors') {
    if (key === '__default__') throw bad('the default sponsor can be changed but not removed (credit patients would be held)')
    const m = readJson(F.sponsors, {})
    if (!m[key]) return 0
    delete m[key]; writeJson(F.sponsors, m); return 1
  }
  if (PRESC_TYPES[type] || type === 'diagnosisNames') {
    const cfg = readJson(F.presc, {})
    if (!(cfg[type] || {})[key]) return 0
    delete cfg[type][key]; writeJson(F.presc, cfg); return 1
  }
  throw bad('unknown mapping type ' + type)
}

async function search(type, side, q) {
  q = String(q || '').replace(/[&#?=+%]/g, ' ').trim()
  if (q.length < 2) return []
  if (side === 'dagu') {
    if (type === 'drugs') return searchItemUnits(q, () => daguItemUnits(`coalesce(iu.is_active,true) and coalesce(i.is_active,true) and concat_ws(' ', p.name, st.name, d.name) ilike $1`, ['%' + q.replace(/\s+/g, '%') + '%']))
    if (type === 'diagnosisTypes' || type === 'diagnosisNames') {
      const n = normText(q)
      return (await daguDiagnoses()).filter(d => normText(d.name).includes(n)).sort((a, b) => a.name.length - b.name.length).slice(0, 60)
    }
    return []
  }
  const res = type === 'drugs' ? 'drug' : 'concept'
  let out = ((await omrs('/' + res + '?q=' + q + '&v=default&limit=50')).results || [])
  // OpenMRS text search needs its search index; when that is empty, fall back to an exact name match.
  if (!out.length) out = ((await omrs('/' + res + '?name=' + q + '&v=default').catch(() => ({}))).results || [])
  return out.map(c => ({ uuid: c.uuid, name: c.display }))
}

// ---------- routes ----------
router.get('/types', safe(async (req, res) => {
  const presc = readJson(F.presc, {}); const loc = readJson(F.location, {})
  const count = {
    dispensingUnits: Object.keys(loc.locationInstitutionMap || {}).length,
    loginRules: (loc.loginLocationMapping || []).length,
    drugs: Object.keys(readJson(F.items, {})).length,
    sponsors: Object.keys(readJson(F.sponsors, {})).length,
    diagnosisNames: Object.keys(presc.diagnosisNames || {}).length
  }
  for (const t of Object.keys(PRESC_TYPES)) count[t] = Object.keys(presc[t] || {}).length
  res.json({ success: true, types: TYPES.map(t => Object.assign({ count: count[t.key] || 0 }, t)) })
}))
router.get('/:type/search', safe(async (req, res) => {
  res.json({ success: true, results: await search(req.params.type, req.query.side === 'openmrs' ? 'openmrs' : 'dagu', req.query.q) })
}))
router.get('/:type', safe(async (req, res) => {
  res.json(Object.assign({ success: true, type: req.params.type }, await readType(req.params.type)))
}))
router.post('/:type/remove', safe(async (req, res) => {
  const n = await removeType(req.params.type, String((req.body || {}).key || ''))
  if (n) log('Removed ' + req.params.type + ' mapping ' + (req.body || {}).key)
  res.json({ success: true, removed: n })
}))
router.post('/:type', safe(async (req, res) => {
  const msg = await saveType(req.params.type, req.body || {})
  log(msg)
  res.json({ success: true, message: msg })
}))

module.exports = router
