require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr'); const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
;(async () => {
  await emr.post(B + '/systemsetting', {})
  const al = JSON.parse((await emr.get(B + '/admissionLocation')).body).results
  const prov = (JSON.parse((await emr.get(B + '/provider?v=custom:(uuid,display)&limit=1')).body).results || [])[0]
  for (const x of al) {
    const w = x.ward
    const s = await emr.get(B + '/ipd/wards/' + w.uuid + '/summary?providerUuid=' + (prov && prov.uuid))
    const p = await emr.get(B + '/ipd/wards/' + w.uuid + '/patients?limit=50&offset=0')
    let pj; try { pj = JSON.parse(p.body) } catch (e) { pj = p.body }
    console.log(w.name.padEnd(22), 'occupied', x.occupiedBeds, 'total', x.totalBeds, '| summary', s.body.slice(0, 120), '| patients', typeof pj === 'object' ? (pj.totalPatients !== undefined ? 'total=' + pj.totalPatients : JSON.stringify(pj).slice(0, 120)) : String(pj).slice(0, 120))
  }
})().catch(e => console.log('ERR', e.message))
