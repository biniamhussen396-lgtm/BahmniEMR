require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr'); const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
;(async () => {
  await emr.post(B + '/systemsetting', {})
  const locs = JSON.parse((await emr.get(B + '/location?q=Labor Ward&v=custom:(uuid,name)')).body).results.filter(l => l.name === 'Labor Ward')
  for (const rep of [1,2]) for (const q of ['ipdPatientsWithLabResults', 'ipdPatientsWithRadiologyResults', 'ipdPatientsWithPathologyResults']) {
    const t = Date.now(); const r = await emr.get(B + '/bahmnicore/sql?q=emrapi.sqlSearch.' + q + '&location_uuid=' + locs[0].uuid)
    let rows; try { rows = JSON.parse(r.body) } catch (e) { rows = r.body }
    console.log(q, Date.now() - t, 'ms', Array.isArray(rows) ? rows.map(x => x.identifier + ' bed ' + x.Bed + ' n=' + x.Results + ' ' + x.LastResult).join(' | ') || '(none)' : String(rows).slice(0, 300))
  }
})().catch(e => console.log('ERR', e.message))
