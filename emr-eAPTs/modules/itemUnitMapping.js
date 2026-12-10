/**
 * Drug (item unit) translation OpenMRS -> this Dagu.
 *
 * Dagu's SavePrescription looks up every prescriptionDetails[].itemUnitId with
 * GetItemUnitByRowGuid and crashes with a 500 (after it has already created the patient)
 * when the id is not in item.item_unit. OpenMRS drug ids can come from another Dagu, so
 * eAPTs checks each id before sending:
 *   1. id exists in this Dagu's item.item_unit            -> send as is
 *   2. id is mapped in item-unit-mapping.json to a known id -> send the mapped id
 *   3. otherwise                                          -> hold the prescription (no request to Dagu)
 * Nothing is written to Dagu. Mappings live only in eAPTs (item-unit-mapping.json).
 *
 * CLI:  node modules/itemUnitMapping.js                      list mappings
 *       node modules/itemUnitMapping.js <openmrsId> <daguItemUnitRowguid> ["drug name"]
 *       node modules/itemUnitMapping.js --remove <openmrsId>
 */
const fs = require('fs')
const path = require('path')
const FILE = path.resolve(__dirname, '../item-unit-mapping.json')
const TTL_MS = 10 * 60 * 1000
let known = null
let knownAt = 0

function pool() { return require('./daguKeys').pool }
function load() { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch (e) { return {} } }
function save(m) { fs.writeFileSync(FILE, JSON.stringify(m, null, 2)) }
const norm = (g) => String(g || '').trim().toLowerCase()

async function knownSet(force) {
  if (!force && known && Date.now() - knownAt < TTL_MS) return known
  const r = await pool().query('select lower(rowguid::text) g from item.item_unit')
  known = new Set(r.rows.map(x => x.g))
  knownAt = Date.now()
  return known
}

async function resolve(itemUnitId, drugName) {
  const g = norm(itemUnitId)
  const s = await knownSet()
  if (s.has(g)) return g
  const m = load()[g]
  if (m && m.daguRowguid && s.has(norm(m.daguRowguid))) return norm(m.daguRowguid)
  const err = new Error('drug "' + (drugName || g) + '" (' + g + ') is not in this Dagu and has no drug mapping')
  err.unmappedDrug = { openmrsId: g, drugName: drugName || '' }
  throw err
}

async function set(openmrsId, daguRowguid, drugName) {
  const s = await knownSet(true)
  if (!s.has(norm(daguRowguid))) throw new Error('Dagu item unit ' + daguRowguid + ' does not exist in item.item_unit')
  const m = load()
  m[norm(openmrsId)] = { daguRowguid: norm(daguRowguid), drugName: drugName || (m[norm(openmrsId)] || {}).drugName || '', updatedAt: new Date().toISOString() }
  save(m)
  return m[norm(openmrsId)]
}

function remove(openmrsId) { const m = load(); delete m[norm(openmrsId)]; save(m) }

module.exports = { resolve, set, remove, load, knownSet }

if (require.main === module) {
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
  const a = process.argv.slice(2)
  ;(async () => {
    if (a[0] === '--remove' && a[1]) { remove(a[1]); console.log('removed', a[1]) }
    else if (a.length >= 2) console.log('mapped', a[0], '->', JSON.stringify(await set(a[0], a[1], a.slice(2).join(' '))))
    else console.log(JSON.stringify(load(), null, 2))
    await pool().end()
  })().catch(e => { console.error('ERROR', e.message); process.exit(1) })
}
