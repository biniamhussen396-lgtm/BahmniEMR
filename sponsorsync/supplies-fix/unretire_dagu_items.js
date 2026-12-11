require('dotenv').config({path:'/app/.env'})
const emr = require('/app/modules/emr')
const chk = require('/app/supply_check.tmp.json')
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const APPLY = process.argv.includes('--apply')
;(async () => {
  const list = chk.directRetired
  console.log('retired Dagu items:', list.length)
  let ok = 0, fail = 0
  for (const x of list) {
    if (!APPLY) { console.log('  would un-retire', x.g, x.name); continue }
    try {
      const pr = await emr.post(B + '/drug/' + x.g, { retired: false }); if (pr.statusCode >= 300) console.log('  post', pr.statusCode, JSON.stringify(pr.body).slice(0,200))
      const d = (await emr.get(B + '/drug/' + x.g + '?v=default')).body
      const r = (typeof d === 'string' ? JSON.parse(d) : d).retired
      if (r === false) ok++; else { fail++; console.log('  still retired', x.g, x.name) }
    } catch (e) { fail++; console.log('  FAIL', x.g, x.name, e.message) }
  }
  if (APPLY) console.log('un-retired:', ok, 'failed:', fail)
})()
