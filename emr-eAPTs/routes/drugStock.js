'use strict'
/**
 * GET /drug-stock[?refresh=1]
 *
 * Stock of every Dagu item, for the Bahmni Medications tab (stock-out flag on the drug search).
 * Read-only: reads Dagu's database (track.soh for the facility stores, track.bincard for the
 * dispensing units that keep bin cards). Nothing is written to Dagu.
 *
 * Answer: { success, updatedAt, holders: [names], items: { "<uuid>": { q: <usable qty>, u: "<unit>" } } }
 *   - keys are Dagu item-unit rowguids (= OpenMRS drug uuid when linked directly) and, for drugs
 *     mapped in item-unit-mapping.json, the OpenMRS drug uuid as well.
 *   - an item with a stock record and q <= 0 is stocked out; a Dagu item with no entry has never
 *     been stocked.
 */
const express = require('express')
const fs = require('fs')
const path = require('path')
const winston = require('winston')

const router = express.Router()
const TTL = 5 * 60 * 1000
let cache = null
let inFlight = null

// Per-installation files (local profile): emr-eAPTs/local/ when it exists, see modules/envFile.js.
let envFile
try { envFile = require('../modules/envFile') } catch (e) { envFile = { file: (n) => path.join(__dirname, '..', n) } }
function readJson (file, fallback) {
  try { return JSON.parse(fs.readFileSync(envFile.file(file), 'utf8')) } catch (e) { return fallback }
}

async function load () {
  const pool = require('../modules/daguKeys').pool
  const loc = readJson('location-mapping.json', {})
  const duGuids = [...new Set(Object.values(loc.locationInstitutionMap || {}).concat(loc.defaultInstitutionId || [])
    .map(g => String(g).toLowerCase()))]
  if (!duGuids.length) throw new Error('No dispensing units in location-mapping.json')

  const r = await pool.query(`
    with du as (
      select id, parent_institution_id p from institution.institution where lower(rowguid::text) = any($1::text[])
    ),
    holders as (
      select distinct s.institution_id id from track.soh s
        join institution.institution i on i.id = s.institution_id
       where s.is_active and i.parent_institution_id in (select p from du)
    ),
    st as (
      select s.item_unit_id, sum(s.usable_soh) q from track.soh s
       where s.is_active and s.institution_id in (select id from holders) group by 1
    ),
    bc as (
      select b.item_unit_id, sum(b.usable_soh) q from track.bincard b
       where b.latest = 1 and b.institution_id in (select id from du) group by 1
    ),
    al as (select item_unit_id, q from st union all select item_unit_id, q from bc)
    select lower(iu.rowguid::text) g, sum(al.q)::float q, max(un.name) u
      from al join item.item_unit iu on iu.id = al.item_unit_id
      left join item.unit un on un.id = iu.unit_id
     group by 1`, [duGuids])

  const holderNames = await pool.query(`
    select distinct i.name from track.soh s join institution.institution i on i.id = s.institution_id
     where s.is_active and i.parent_institution_id in
       (select parent_institution_id from institution.institution where lower(rowguid::text) = any($1::text[]))
    union
    select distinct i.name from track.bincard b join institution.institution i on i.id = b.institution_id
     where b.latest = 1 and lower(i.rowguid::text) = any($1::text[])`, [duGuids])

  const items = {}
  for (const x of r.rows) items[x.g] = { q: Math.max(0, Math.round((x.q || 0) * 100) / 100), u: x.u || '' }
  // Drugs whose OpenMRS uuid differs from Dagu: answer for the OpenMRS uuid too.
  const mapped = readJson('item-unit-mapping.json', {})
  let alias = 0
  for (const [omrsUuid, m] of Object.entries(mapped)) {
    const g = String((m && m.daguRowguid) || '').toLowerCase()
    if (g && items[g] && !items[omrsUuid.toLowerCase()]) { items[omrsUuid.toLowerCase()] = items[g]; alias++ }
  }
  const out = {
    success: true,
    updatedAt: new Date().toISOString(),
    holders: holderNames.rows.map(h => String(h.name).trim()),
    counts: { withRecord: r.rows.length, stockedOut: r.rows.filter(x => !(x.q > 0)).length, mappedAliases: alias },
    items
  }
  winston.info(`[drug-stock] ${out.counts.withRecord} Dagu items with stock records, ${out.counts.stockedOut} stocked out`)
  return out
}

router.get('/', async (req, res) => {
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true'
  try {
    if (!refresh && cache && Date.now() - cache.at < TTL) return res.json(cache.v)
    if (!inFlight) inFlight = load().finally(() => { inFlight = null })
    const v = await inFlight
    cache = { at: Date.now(), v }
    res.json(v)
  } catch (e) {
    winston.warn('[drug-stock] ' + e.message)
    if (cache) return res.json(Object.assign({}, cache.v, { stale: true, error: e.message }))
    res.status(503).json({ success: false, error: e.message, items: {} })
  }
})

module.exports = router
