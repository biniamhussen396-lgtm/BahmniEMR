// READ-ONLY: shows how Dagu stores payment type / payment detail / sponsor / insurance number,
// and which billing attributes OpenMRS has. Usage: node modules/diagBilling.js [daguPrescriptionId]
const path = require('path'); require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const pool = require('./daguKeys').pool
const q = async (s, p) => (await pool.query(s, p)).rows
;(async () => {
  const t = await q(`select table_schema s, table_name t, string_agg(column_name, ',' order by ordinal_position) c from information_schema.columns
     where table_schema not in ('pg_catalog','information_schema') and (table_name ilike '%payment%' or table_name ilike '%sponsor%' or table_name ilike '%credit%' or table_name ilike '%insur%' or table_name ilike '%exempt%' or table_name ilike '%free%')
     group by 1,2 order by 1,2`)
  console.log('== Dagu tables'); t.forEach(x => console.log(`  ${x.s}.${x.t}: ${x.c}`))
  const pc = await q(`select column_name c from information_schema.columns where table_schema='du' and table_name='patient' order by ordinal_position`)
  console.log('== du.patient columns: ' + pc.map(x => x.c).join(','))
  for (const x of t.filter(x => !/mapping|_log|audit/.test(x.s + x.t))) {
    const n = (await q(`select count(*) n from "${x.s}"."${x.t}"`))[0].n
    console.log(`\n== ${x.s}.${x.t} (${n} rows)`)
    if (n <= 80) (await q(`select * from "${x.s}"."${x.t}" order by 1 limit 80`)).forEach(r => console.log('  ' + JSON.stringify(r, (k, v) => /date|_by$|rowguid/.test(k) ? undefined : v)))
  }
  console.log('\n== mapping.payment_type'); (await q(`select * from mapping.payment_type`)).forEach(r => console.log('  ' + JSON.stringify(r, (k, v) => /date|_by$/.test(k) ? undefined : v)))
  const id = process.argv[2]
  if (id) {
    const p = await q(`select pa.* from du.prescription pr join du.patient pa on pa.id = pr.patient_id where pr.id = $1`, [id])
    console.log(`\n== patient of Dagu prescription ${id}`); p.forEach(r => console.log('  ' + JSON.stringify(r)))
  }
  // a few patients that were completed by hand in Dagu (have sponsor or insurance number)
  console.log('\n== recent patients with sponsor/insurance filled (entered in Dagu)')
  ;(await q(`select id, card_number, payment_type_id, sponsor_id, insurance_number from du.patient where sponsor_id is not null or coalesce(insurance_number,'') <> '' order by id desc limit 8`)).forEach(r => console.log('  ' + JSON.stringify(r)))
  console.log('\n== payment_type_id used by patients'); (await q(`select payment_type_id, count(*) n from du.patient group by 1 order by 2 desc limit 20`)).forEach(r => console.log('  ' + JSON.stringify(r)))
  await pool.end()
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
