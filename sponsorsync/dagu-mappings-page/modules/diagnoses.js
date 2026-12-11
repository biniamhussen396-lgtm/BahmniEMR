'use strict'
/**
 * Diagnoses for a prescription, taken from OpenMRS at send time.
 *
 * Bahmni records each diagnosis as a "Visit Diagnoses" obs group holding either a
 * "Coded Diagnosis" (a concept) or a "Non-coded Diagnosis" (free text), plus order,
 * certainty, status and a "revised" flag. Doctors at BMH mostly use the free-text kind,
 * which the prescription SQL never read, so Dagu got no diagnosis.
 *
 * getForEncounter(encounterUuid) reads the diagnoses of the prescription's own encounter,
 * or, when that encounter has none, of the whole visit. Each one is matched to a Dagu
 * DiagnosisType: first through prescription-mapping.json diagnosisTypes (OpenMRS concept
 * uuid -> Dagu), then by exact name (case, punctuation, ICD codes in brackets ignored).
 * Names that match nothing are returned as unmatched, for the "Dx:" note.
 */
const fs = require('fs')
const path = require('path')
const winston = require('winston')

let envFile
try { envFile = require('./envFile') } catch (e) { envFile = { file: (n) => path.join(__dirname, '..', n) } }
const CACHE_FILE = envFile.file('dagu-diagnosis-types.json')
const MAPPING_FILE = envFile.file('prescription-mapping.json')
const LIST_TTL_MS = 12 * 3600 * 1000
const OPENMRS_BASE = 'http://openmrs:8080/openmrs/ws/rest/v1'

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\([^)]*icd[^)]*\)/g, ' ') // "(ED63.0 - ICD-11)"
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}
// Name variants to try, most exact first.
function variants(name) {
  const out = []
  const add = (s) => { const n = norm(s); if (n && !out.includes(n)) out.push(n) }
  const raw = String(name || '')
  add(raw)
  const noIcd = raw.replace(/\([^)]*icd[^)]*\)/gi, ' ')
  add(noIcd.replace(/\([^)]*\)/g, ' ')) // "Tinea capitis (superinfected)" -> "tinea capitis"
  const m = noIcd.replace(/\([^)]*\)/g, ' ').match(/^\s*([^,]+),\s*([^,]+)\s*$/) // "Conjunctivitis, allergic"
  if (m) add(m[2] + ' ' + m[1])
  add(noIcd.replace(/,?\s*unspecified\s*$/i, ''))
  return out
}

let list = null // { at, byRowguid: {}, byName: {} }
function index(items) {
  const byRowguid = {}
  const byName = {}
  const alt = {}
  // prefer an active entry; among equals keep the lowest id (stable)
  const put = (m, k, rec) => { const prev = m[k]; if (!prev || (rec.active && !prev.active) || (rec.active === prev.active && rec.id < prev.id)) m[k] = rec }
  for (const d of items) {
    if (!d || !d.rowguid) continue
    const rec = { id: Number(d.id), rowguid: String(d.rowguid).toLowerCase(), name: d.name, active: d.isActive !== false }
    byRowguid[rec.rowguid] = rec
    const k = norm(d.name)
    if (!k) continue
    put(byName, k, rec)
    // Dagu often writes "Tinea Barbae/Capitis (Tinea barbae and tinea capitis)": also index the
    // words in brackets and each "x and y" part of them, but never over an exact name.
    const inner = String(d.name).match(/\(([^)]+)\)\s*$/)
    if (inner) for (const part of [inner[1], ...inner[1].split(/\s+and\s+/i)]) { const pk = norm(part); if (pk && pk.length > 3) put(alt, pk, rec) }
  }
  for (const [k, rec] of Object.entries(alt)) if (!byName[k]) byName[k] = rec
  return { byRowguid, byName }
}
async function daguList() {
  if (list && Date.now() - list.at < LIST_TTL_MS) return list
  try {
    const dc = require('./daguClient')
    const resp = await dc.getDiagnosisTypes()
    const body = resp && resp.body
    const items = body && (Array.isArray(body.model) ? body.model : Array.isArray(body) ? body : null)
    if (resp.statusCode === 200 && items && items.length) {
      list = Object.assign({ at: Date.now() }, index(items))
      try { fs.writeFileSync(CACHE_FILE, JSON.stringify(items.map(d => ({ id: d.id, rowguid: d.rowguid, name: d.name, isActive: d.isActive })))) } catch (e) {}
      return list
    }
    throw new Error('HTTP ' + (resp && resp.statusCode))
  } catch (e) {
    winston.warn('[diagnosis] Dagu diagnosis list not loaded (' + e.message + '), using saved copy')
    try {
      const items = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'))
      list = Object.assign({ at: Date.now() - LIST_TTL_MS + 600000 }, index(items)) // retry in 10 min
      return list
    } catch (e2) { return null }
  }
}

/** Every Dagu DiagnosisType ({ id, rowguid, name, active }), for the Dagu Mappings page. */
async function allDaguDiagnoses() {
  const l = await daguList()
  return l ? Object.values(l.byRowguid) : []
}

/** Dagu numeric id for a Dagu DiagnosisType rowguid (used by daguKeys when creating a mapping row). */
async function daguIdForRowguid(rowguid) {
  const l = await daguList()
  const rec = l && l.byRowguid[String(rowguid || '').toLowerCase()]
  return rec ? rec.id : null
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return {} } }

// obsList: full-rep obs of an encounter (members and groups flat, linked by obsGroup).
function diagnosesFromObs(obsList) {
  const live = (obsList || []).filter(o => o && !o.voided)
  const groups = live.filter(o => o.concept && o.concept.display === 'Visit Diagnoses')
  const out = []
  for (const g of groups) {
    const m = {}
    for (const o of live) {
      if (o.obsGroup && o.obsGroup.uuid === g.uuid && o.concept) m[o.concept.display] = o.value
    }
    const val = (v) => (v && typeof v === 'object') ? (v.display || '') : String(v == null ? '' : v)
    if (/^true$/i.test(val(m['Bahmni Diagnosis Revised']).trim())) continue
    if (/ruled out/i.test(val(m['Bahmni Diagnosis Status']))) continue
    const coded = m['Coded Diagnosis']
    const text = m['Non-coded Diagnosis']
    const primary = /primary/i.test(val(m['Diagnosis order']))
    if (coded && typeof coded === 'object') out.push({ name: coded.display, conceptUuid: coded.uuid, primary })
    else if (text) out.push({ name: String(text).trim(), conceptUuid: null, primary })
  }
  return out
}

async function getJson(url) {
  const resp = await require('./emr').get(url)
  if (resp.statusCode !== 200) throw new Error('OpenMRS HTTP ' + resp.statusCode)
  return typeof resp.body === 'string' ? JSON.parse(resp.body) : resp.body
}

/**
 * Returns { source, matched: [{name, daguRowguid, daguName}], unmatched: [name] } or null if
 * OpenMRS could not be read (the caller then keeps what it had).
 */
async function getForEncounter(encounterUuid) {
  if (!encounterUuid) return null
  let found = []
  let source = 'encounter'
  try {
    // (custom representations are refused for this user, so full/default reps are used)
    const obsOf = async (encUuid) => (await getJson(`${OPENMRS_BASE}/obs?encounter=${encUuid}&v=full&limit=100`)).results || []
    found = diagnosesFromObs(await obsOf(encounterUuid))
    if (!found.length) {
      const enc = await getJson(`${OPENMRS_BASE}/encounter/${encounterUuid}`)
      if (enc.visit && enc.visit.uuid) {
        const visit = await getJson(`${OPENMRS_BASE}/visit/${enc.visit.uuid}`)
        for (const e of visit.encounters || []) {
          if (e.uuid === encounterUuid) continue
          found.push(...diagnosesFromObs(await obsOf(e.uuid)))
        }
        source = 'visit'
      }
    }
  } catch (e) {
    winston.warn('[diagnosis] could not read diagnoses for encounter ' + encounterUuid + ': ' + e.message)
    return null
  }
  // primary first, then unique by name
  found.sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0))
  const seen = new Set()
  found = found.filter(d => { const k = norm(d.name); if (!k || seen.has(k)) return false; seen.add(k); return true })

  const cfgAll = readJson(MAPPING_FILE)
  const cfgMap = cfgAll.diagnosisTypes || {}
  // typed-text aliases set on the Dagu Mappings page, e.g. "AD" -> Atopic dermatitis (keys: lower case, a-z0-9 and single spaces)
  const aliases = cfgAll.diagnosisNames || {}
  const aliasKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const l = await daguList()
  const matched = []
  const unmatched = []
  for (const d of found) {
    let hit = null
    const m = d.conceptUuid && cfgMap[d.conceptUuid]
    if (m && m.daguRowguid) hit = { daguRowguid: String(m.daguRowguid).toLowerCase(), daguName: m.daguName || m.name || '' }
    if (!hit) {
      const raw = String(d.name || '')
      for (const k of [aliasKey(raw), aliasKey(raw.replace(/\([^)]*\)/g, ' '))]) {
        const a = k && aliases[k]
        if (a && a.daguRowguid) { hit = { daguRowguid: String(a.daguRowguid).toLowerCase(), daguName: a.daguName || '' }; break }
      }
    }
    if (!hit && l) {
      for (const v of variants(d.name)) { const rec = l.byName[v]; if (rec) { hit = { daguRowguid: rec.rowguid, daguName: rec.name }; break } }
    }
    if (hit && !matched.some(x => x.daguRowguid === hit.daguRowguid)) matched.push(Object.assign({ name: d.name }, hit))
    else if (!hit) unmatched.push(d.name)
  }
  return { source, matched, unmatched }
}

const DX_NOTE_RE = /(\s*\|\s*)?Dx:[^|]*/g
function stripDxNote(s) { return String(s || '').replace(DX_NOTE_RE, '').replace(/^\s*\|\s*/, '').trim() }

/**
 * Replace item.prescriptionDiagnosis (and the "Dx:" note) with the OpenMRS diagnoses.
 * Never throws: on any problem the item is left as the SQL built it.
 */
async function applyToItem(item) {
  try {
    const encUuid = item && item._meta && item._meta.encounterUuid
    const dx = await getForEncounter(encUuid)
    if (!dx) return
    item._meta.diagnoses = { source: dx.source, sent: dx.matched.map(m => m.daguName || m.name), note: dx.unmatched }
    if (!dx.matched.length && !dx.unmatched.length) return // nothing recorded in OpenMRS: keep SQL result
    item.prescriptionDiagnosis = dx.matched.map(m => ({ diagnosisTypeId: m.daguRowguid, additionalInfo: '' }))
    const details = item.prescriptionDetails || []
    if (details.length) {
      details[0].additionalNote = stripDxNote(details[0].additionalNote)
      if (dx.unmatched.length) {
        const note = 'Dx: ' + dx.unmatched.join(', ')
        details[0].additionalNote = details[0].additionalNote ? details[0].additionalNote + ' | ' + note : note
      }
    }
    winston.info('[diagnosis] card ' + (item._meta.cardNumber || '') + ' (' + dx.source + '): sent ' +
      (item._meta.diagnoses.sent.join(', ') || '-') + (dx.unmatched.length ? '; as note: ' + dx.unmatched.join(', ') : ''))
  } catch (e) {
    winston.warn('[diagnosis] ' + e.message)
  }
}

module.exports = { getForEncounter, applyToItem, daguIdForRowguid, allDaguDiagnoses, variants, norm, stripDxNote }
