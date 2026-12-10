// READ-ONLY: checks every drug (itemUnitId) in the pending prescriptions against Dagu.
// Dagu's SavePrescription looks each one up with GetItemUnitByRowGuid and crashes (500)
// when it is not found. Prints which ids are missing and in which Dagu table they do exist.
const path = require('path'); require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs'); const { Pool } = require('pg')
const emr = require('./emr'); const mapping = require('./mapping')
const pool = new Pool({ host: process.env.DAGU_DB_HOST, port: parseInt(process.env.DAGU_DB_PORT || '5432'), database: process.env.DAGU_DB_NAME || 'eapts_dev', user: process.env.DAGU_DB_USER || 'postgres', password: process.env.DAGU_DB_PASSWORD || '6h5Q4W4gPC', max: 2 })
const q = async (s, p) => (await pool.query(s, p)).rows
;(async () => {
  const cols = await q(`select table_schema s, table_name t, column_name c, data_type d from information_schema.columns
    where table_schema not in ('pg_catalog','information_schema') and (column_name ilike '%rowguid%' or column_name ilike '%row_guid%')`)
  const iu = cols.filter(x => x.t === 'item_unit')
  console.log('item_unit tables:', iu.map(x => `${x.s}.${x.t}.${x.c}`).join(', ') || '(none found)')
  if (iu[0]) {
    const c = await q(`select column_name from information_schema.columns where table_schema=$1 and table_name='item_unit' order by ordinal_position`, [iu[0].s])
    console.log('item_unit columns:', c.map(x => x.column_name).join(', '))
    console.log('item_unit rows:', (await q(`select count(*) n from "${iu[0].s}".item_unit`))[0].n)
  }
  const last = Number(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../orderNumber.json'), 'utf8')).orderNumber) || 0
  const res = await emr.get(process.env.API + '&orderNumber=' + last)
  const rows = typeof res.body === 'string' ? JSON.parse(res.body) : res.body
  const names = {}
  for (const r of rows) if (r.itemUnitId) names[String(r.itemUnitId).trim().toLowerCase()] = r.drugName || r.drug_name || r.itemName || r.name || ''
  if (rows[0]) console.log('OpenMRS row fields:', Object.keys(rows[0]).join(', '))
  const groups = {}
  for (const r of rows) if (Number(r.orderNumber) > last) (groups[r.rowGuid] = groups[r.rowGuid] || []).push(r)
  const items = await mapping.mappingRequest(groups)
  const ids = {}
  let badRx = 0
  for (const it of items) {
    const ds = it.prescriptionDetails || []
    let bad = false
    for (const d of ds) { const g = String(d.itemUnitId || '').toLowerCase(); (ids[g] = ids[g] || { n: 0, rx: new Set() }).n++; ids[g].rx.add(it.rowGuid) }
    it._ds = ds.map(d => String(d.itemUnitId || '').toLowerCase())
  }
  const found = {}
  for (const g of Object.keys(ids)) {
    found[g] = iu[0] ? (await q(`select count(*) n from "${iu[0].s}".item_unit where "${iu[0].c}"::text = $1`, [g]))[0].n > 0 : false
  }
  for (const it of items) if (it._ds.some(g => !found[g])) badRx++
  console.log('\npending prescriptions:', items.length, '| with a drug Dagu does not know:', badRx)
  console.log('distinct drugs:', Object.keys(ids).length, '| missing in item_unit:', Object.keys(ids).filter(g => !found[g]).length)
  const uuidCols = cols.filter(x => x.d === 'uuid' || x.d.startsWith('character') || x.d === 'text')
  for (const g of Object.keys(ids).filter(g => !found[g])) {
    const where = []
    for (const c of uuidCols) {
      try { const r = await q(`select count(*) n from "${c.s}"."${c.t}" where "${c.c}"::text = $1`, [g]); if (Number(r[0].n) > 0) where.push(`${c.s}.${c.t}.${c.c}`) } catch (e) { }
    }
    console.log(`  MISSING ${g}  "${names[g] || ''}"  in ${ids[g].rx.size} prescription(s)  | found instead in: ${where.join(', ') || 'nowhere'}`)
  }
  await pool.end()
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
