// READ-ONLY: for every drug in the pending prescriptions that this Dagu does not know,
// list Dagu item units whose item matches the drug's generic name, best matches first,
// and print the command to map it.   node modules/diagDrugMatch.js
const path = require('path'); require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs')
const emr = require('./emr'); const mapping = require('./mapping'); const ium = require('./itemUnitMapping')
const pool = require('./daguKeys').pool
const q = async (s, p) => (await pool.query(s, p)).rows
const strs = (o) => Object.entries(o || {}).filter(([k, v]) => typeof v === 'string' && v && !/rowguid|date|_by$/i.test(k) && !/^[0-9a-f-]{36}$/i.test(v)).map(([k, v]) => v)
;(async () => {
  const hasUnit = (await q("select 1 from information_schema.tables where table_schema='item' and table_name='unit'")).length > 0
  const last = Number(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../orderNumber.json'), 'utf8')).orderNumber) || 0
  const res = await emr.get(process.env.API + '&orderNumber=' + last)
  const rows = typeof res.body === 'string' ? JSON.parse(res.body) : res.body
  const drugs = {}
  for (const r of rows) if (Number(r.orderNumber) > last && r.itemUnitId) drugs[String(r.itemUnitId).trim().toLowerCase()] = r.drug_name || ''
  const known = await ium.knownSet(true)
  const maps = ium.load()
  const missing = Object.entries(drugs).filter(([g]) => !known.has(g) && !(maps[g] && known.has(maps[g].daguRowguid)))
  console.log('drugs in pending prescriptions:', Object.keys(drugs).length, '| not in this Dagu and not mapped:', missing.length)
  for (const [g, name] of missing) {
    const generic = (name.toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !/^(acid|sodium|potassium|vitamin|tablet|capsule|syrup|suspension|oral)$/.test(w)).sort((a, b) => b.length - a.length)[0] || ''
    const nums = (name.match(/\d+(\.\d+)?/g) || [])
    console.log(`\n=== ${name}   (OpenMRS id ${g})`)
    if (!generic) { console.log('   (no generic name to search)'); continue }
    const c = await q(`select iu.rowguid::text g, coalesce(iu.is_active,true) and coalesce(i.is_active,true) active,
        coalesce(iu.is_default_facility,false) deflt, p.name product, st.name strength, d.name dosage, u.name unit
      from item.item_unit iu join item.item i on i.id = iu.item_id join item.product p on p.id = i.product_id
      left join item.strength st on st.id = i.strength_id left join item.dosage d on d.id = i.dosage_id
      left join item.unit u on u.id = iu.unit_id
      where p.name ilike $1 limit 200`, ['%' + generic + '%'])
    const form = /\/\s*5\s*ml|syrup|suspension/i.test(name) ? /syrup|susp|oral (liquid|solution)|\/\s*5\s*ml/i : /tab|cap/i
    const scored = c.map(x => {
      const text = [x.product, x.strength, x.dosage].filter(Boolean).join(' ')
      const hits = nums.filter(n => new RegExp('(^|[^0-9.])' + n.replace('.', '\\.') + '([^0-9]|$)').test(text)).length
      const score = hits * 4 + (form.test(text + ' ' + (x.unit || '')) ? 2 : 0) + (x.active ? 1 : 0) + (x.deflt ? 1 : 0)
      return { g: x.g, text, unit: x.unit || '', active: x.active, deflt: x.deflt, score }
    }).sort((a, b) => b.score - a.score).slice(0, 5)
    if (!scored.length) { console.log('   no Dagu item contains "' + generic + '"'); continue }
    scored.forEach((x, i) => console.log(`   ${i + 1}. ${x.g}  ${x.text.slice(0, 90)}  [unit: ${x.unit}]${x.deflt ? ' (facility default)' : ''}${x.active ? '' : ' (inactive)'}`))
    console.log(`   map: node modules/itemUnitMapping.js ${g} ${scored[0].g} "${name}"`)
  }
  await pool.end()
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
