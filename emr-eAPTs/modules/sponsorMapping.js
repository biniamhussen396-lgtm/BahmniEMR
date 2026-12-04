'use strict'
/**
 * OpenMRS CreditCompany  <->  Dagu sponsor mapping (common.sponsor_mapping)
 *
 *  - ensureTable()        creates common.sponsor_mapping if missing
 *  - syncByName()         maps every OpenMRS CreditCompany answer to the Dagu
 *                         sponsor with the same name (case/space-insensitive)
 *  - setManual(uuid, id)  pin a mapping by hand (when names differ)
 *
 * Run inside the container:
 *   docker compose exec emr-eapts node modules/sponsorMapping.js            (sync + report)
 *   docker compose exec emr-eapts node modules/sponsorMapping.js <omrsConceptUuid> <daguSponsorId>
 */
const path = require('path')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const { Pool } = require('pg')
const emr = require('./emr')

const pool = new Pool({
  host: process.env.DAGU_DB_HOST || 'host.docker.internal',
  port: parseInt(process.env.DAGU_DB_PORT || '5432'),
  database: process.env.DAGU_DB_NAME || 'eapts_dev',
  user: process.env.DAGU_DB_USER || 'postgres',
  password: process.env.DAGU_DB_PASSWORD || '6h5Q4W4gPC',
  max: 2,
  connectionTimeoutMillis: 5000
})

const OPENMRS_BASE = 'http://openmrs:8080/openmrs/ws/rest/v1'
const CREDIT_COMPANY_ATTR = 'CreditCompany'

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

async function ensureTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS common.sponsor_mapping (
      openmrs_concept_uuid  varchar(64) PRIMARY KEY,
      openmrs_name          varchar(255),
      dagu_sponsor_id       integer NOT NULL,
      dagu_sponsor_name     varchar(255),
      is_manual             boolean NOT NULL DEFAULT false,
      updated_at            timestamptz NOT NULL DEFAULT now()
    )`)
}

// Locate Dagu's sponsor table (schema differs between Dagu builds)
async function findSponsorTable() {
  const r = await pool.query(`
    SELECT t.table_schema, t.table_name
    FROM information_schema.tables t
    WHERE t.table_name IN ('sponsor', 'sponsors') AND t.table_type = 'BASE TABLE'
      AND EXISTS (SELECT 1 FROM information_schema.columns c
                  WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name AND c.column_name = 'name')
    ORDER BY (t.table_schema = 'du') DESC, (t.table_schema = 'common') DESC
    LIMIT 1`)
  if (!r.rows.length) throw new Error('Dagu sponsor table not found')
  return `"${r.rows[0].table_schema}"."${r.rows[0].table_name}"`
}

async function getDaguSponsors() {
  const table = await findSponsorTable()
  const r = await pool.query(`SELECT * FROM ${table}`)
  const sponsors = r.rows.filter(x => x.is_active !== false).map(x => ({ id: x.id, name: x.name }))
  return { table, sponsors }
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

async function upsert(uuid, omrsName, sponsorId, sponsorName, manual) {
  await pool.query(`
    INSERT INTO common.sponsor_mapping (openmrs_concept_uuid, openmrs_name, dagu_sponsor_id, dagu_sponsor_name, is_manual, updated_at)
    VALUES ($1, $2, $3, $4, $5, now())
    ON CONFLICT (openmrs_concept_uuid) DO UPDATE
      SET openmrs_name = EXCLUDED.openmrs_name,
          dagu_sponsor_id = EXCLUDED.dagu_sponsor_id,
          dagu_sponsor_name = EXCLUDED.dagu_sponsor_name,
          is_manual = EXCLUDED.is_manual,
          updated_at = now()
      WHERE common.sponsor_mapping.is_manual = false OR EXCLUDED.is_manual = true`,
    [uuid, omrsName, sponsorId, sponsorName, manual])
}

async function syncByName() {
  await ensureTable()
  const [{ table, sponsors }, companies] = await Promise.all([getDaguSponsors(), getOpenmrsCreditCompanies()])
  const byName = new Map(sponsors.map(s => [norm(s.name), s]))
  const mapped = []
  const unmatched = []
  for (const c of companies) {
    const s = byName.get(norm(c.name))
    if (s) { await upsert(c.uuid, c.name, s.id, s.name, false); mapped.push(`${c.name} -> ${s.name} (#${s.id})`) }
    else unmatched.push(`${c.name}  [${c.uuid}]`)
  }
  const existing = await pool.query('SELECT openmrs_name, dagu_sponsor_id, dagu_sponsor_name, is_manual FROM common.sponsor_mapping ORDER BY openmrs_name')
  return { daguSponsorTable: table, daguSponsors: sponsors, mapped, unmatched, mappingTable: existing.rows }
}

async function setManual(uuid, sponsorId) {
  await ensureTable()
  const { sponsors } = await getDaguSponsors()
  const s = sponsors.find(x => Number(x.id) === Number(sponsorId))
  if (!s) throw new Error('Dagu sponsor id ' + sponsorId + ' not found')
  const companies = await getOpenmrsCreditCompanies()
  const c = companies.find(x => x.uuid === uuid)
  await upsert(uuid, c ? c.name : null, s.id, s.name, true)
  return `${c ? c.name : uuid} -> ${s.name} (#${s.id}) [manual]`
}

async function getOverview() {
  await ensureTable()
  const [{ sponsors }, companies, rows] = await Promise.all([
    getDaguSponsors(),
    getOpenmrsCreditCompanies(),
    pool.query('SELECT openmrs_concept_uuid, openmrs_name, dagu_sponsor_id, dagu_sponsor_name, is_manual, updated_at FROM common.sponsor_mapping')
  ])
  const byUuid = new Map(rows.rows.map(r => [r.openmrs_concept_uuid, r]))
  const items = companies.map(c => {
    const m = byUuid.get(c.uuid)
    return {
      openmrsConceptUuid: c.uuid,
      openmrsName: c.name,
      daguSponsorId: m ? m.dagu_sponsor_id : null,
      daguSponsorName: m ? m.dagu_sponsor_name : null,
      isManual: m ? m.is_manual : false,
      updatedAt: m ? m.updated_at : null
    }
  })
  // mappings whose OpenMRS concept is no longer a CreditCompany answer
  const orphans = rows.rows.filter(r => !companies.some(c => c.uuid === r.openmrs_concept_uuid))
  return { success: true, items, daguSponsors: sponsors, orphans }
}

async function remove(uuid) {
  await ensureTable()
  const r = await pool.query('DELETE FROM common.sponsor_mapping WHERE openmrs_concept_uuid = $1', [uuid])
  return r.rowCount
}

module.exports = { ensureTable, syncByName, setManual, getOverview, remove }

if (require.main === module) {
  const [uuid, sponsorId] = process.argv.slice(2)
  const job = uuid && sponsorId ? setManual(uuid, sponsorId) : syncByName()
  job.then(r => { console.log(typeof r === 'string' ? r : JSON.stringify(r, null, 2)) })
    .catch(e => { console.error('ERROR: ' + e.message); process.exitCode = 1 })
    .finally(() => pool.end())
}
