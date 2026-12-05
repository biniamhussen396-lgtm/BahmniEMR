'use strict'
/**
 * OpenMRS CreditCompany  ->  Dagu sponsor mapping, stored in eAPTs (sponsor-mapping.json).
 * Dagu is only READ (its sponsor list); nothing is written to Dagu here.
 *
 *   docker compose exec emr-eapts node modules/sponsorMapping.js            (auto-match by name + report)
 *   docker compose exec emr-eapts node modules/sponsorMapping.js <omrsConceptUuid> <daguSponsorId>
 */
const path = require('path')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs')
const emr = require('./emr')

const FILE = path.resolve(__dirname, '../sponsor-mapping.json')
const OPENMRS_BASE = 'http://openmrs:8080/openmrs/ws/rest/v1'
const CREDIT_COMPANY_ATTR = 'CreditCompany'

let _pool = null
function pool() {
  if (!_pool) _pool = require('./daguKeys').pool
  return _pool
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch (e) { return {} }
}
function save(map) { fs.writeFileSync(FILE, JSON.stringify(map, null, 2)) }

// Kept for compatibility with older callers: nothing to create any more.
async function ensureTable() {}

async function getDaguSponsors() {
  const t = await pool().query(`
    SELECT t.table_schema, t.table_name FROM information_schema.tables t
    WHERE t.table_name IN ('sponsor','sponsors') AND t.table_type='BASE TABLE'
      AND EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema=t.table_schema AND c.table_name=t.table_name AND c.column_name='name')
    ORDER BY (t.table_schema='du') DESC, (t.table_schema='common') DESC LIMIT 1`)
  if (!t.rows.length) throw new Error('Dagu sponsor table not found')
  const table = `"${t.rows[0].table_schema}"."${t.rows[0].table_name}"`
  const r = await pool().query(`SELECT * FROM ${table}`)
  return { table, sponsors: r.rows.filter(x => x.is_active !== false).map(x => ({ id: x.id, name: x.name })) }
}

async function getOpenmrsCreditCompanies() {
  const at = await emr.get(`${OPENMRS_BASE}/personattributetype?q=${CREDIT_COMPANY_ATTR}&v=full`)
  const atBody = typeof at.body === 'string' ? JSON.parse(at.body) : at.body
  const attr = (atBody.results || []).find(a => a.display === CREDIT_COMPANY_ATTR || a.name === CREDIT_COMPANY_ATTR)
  if (!attr || !attr.concept) throw new Error('OpenMRS CreditCompany attribute type not found')
  const conceptUuid = attr.concept.uuid || attr.concept
  const c = await emr.get(`${OPENMRS_BASE}/concept/${conceptUuid}?v=full`)
  const cBody = typeof c.body === 'string' ? JSON.parse(c.body) : c.body
  const list = (cBody.answers && cBody.answers.length ? cBody.answers : cBody.setMembers) || []
  return list.map(a => ({ uuid: a.uuid, name: a.display }))
}

function put(map, uuid, omrsName, sponsor, manual) {
  const cur = map[uuid]
  if (cur && cur.isManual && !manual) return false
  map[uuid] = { openmrsName: omrsName, daguSponsorId: sponsor.id, daguSponsorName: sponsor.name, isManual: !!manual, updatedAt: new Date().toISOString() }
  return true
}

async function syncByName() {
  const [{ table, sponsors }, companies] = await Promise.all([getDaguSponsors(), getOpenmrsCreditCompanies()])
  const byName = new Map(sponsors.map(s => [norm(s.name), s]))
  const map = load()
  const mapped = []
  const unmatched = []
  for (const c of companies) {
    const s = byName.get(norm(c.name))
    if (s) { put(map, c.uuid, c.name, s, false); mapped.push(`${c.name} -> ${s.name} (#${s.id})`) } else unmatched.push(`${c.name}  [${c.uuid}]`)
  }
  save(map)
  return { daguSponsorTable: table, daguSponsors: sponsors, mapped, unmatched, mappingFile: FILE }
}

async function setManual(uuid, sponsorId) {
  const { sponsors } = await getDaguSponsors()
  const s = sponsors.find(x => Number(x.id) === Number(sponsorId))
  if (!s) throw new Error('Dagu sponsor id ' + sponsorId + ' not found')
  const companies = await getOpenmrsCreditCompanies()
  const c = uuid === '__default__' ? { name: 'Default for unmapped credit companies' } : companies.find(x => x.uuid === uuid)
  const map = load()
  put(map, uuid, c ? c.name : null, s, true)
  save(map)
  return `${c ? c.name : uuid} -> ${s.name} (#${s.id}) [manual]`
}

async function remove(uuid) {
  const map = load()
  const had = !!map[uuid]
  delete map[uuid]
  save(map)
  return had ? 1 : 0
}

async function getOverview() {
  const [{ sponsors }, companies] = await Promise.all([getDaguSponsors(), getOpenmrsCreditCompanies()])
  const map = load()
  const valid = new Map(sponsors.map(s => [Number(s.id), s]))
  const items = companies.map(c => {
    const m = map[c.uuid]
    const s = m && valid.get(Number(m.daguSponsorId))
    return {
      openmrsConceptUuid: c.uuid,
      openmrsName: c.name,
      daguSponsorId: s ? s.id : null,
      daguSponsorName: s ? s.name : null,
      isManual: m ? !!m.isManual : false,
      updatedAt: m ? m.updatedAt : null
    }
  })
  const orphans = Object.entries(map)
    .filter(([uuid, m]) => uuid !== '__default__' && (!companies.some(c => c.uuid === uuid) || !valid.get(Number(m.daguSponsorId))))
    .map(([uuid, m]) => ({ openmrs_concept_uuid: uuid, openmrs_name: m.openmrsName, dagu_sponsor_id: m.daguSponsorId, dagu_sponsor_name: m.daguSponsorName }))
  const d = map.__default__ && valid.get(Number(map.__default__.daguSponsorId))
  return { success: true, items, daguSponsors: sponsors, orphans, defaultSponsor: d ? { id: d.id, name: d.name } : null }
}

/** Dagu sponsor (id + exact name) for an OpenMRS CreditCompany concept, or null. */
function lookup(creditCompanyUuid) {
  if (!creditCompanyUuid) return null
  const m = load()[creditCompanyUuid]
  return m && m.daguSponsorName ? { id: m.daguSponsorId, name: m.daguSponsorName } : null
}

module.exports = { ensureTable, syncByName, setManual, getOverview, remove, lookup }

if (require.main === module) {
  const [uuid, sponsorId] = process.argv.slice(2)
  const job = uuid && sponsorId ? setManual(uuid, sponsorId) : syncByName()
  job.then(r => { console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 2)) })
    .catch(e => { console.error('ERROR: ' + e.message); process.exitCode = 1 })
    .finally(() => pool().end())
}
