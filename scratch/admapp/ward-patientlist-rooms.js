// bedManagement.sqlGet.patientListForAdmissionLocation: also list beds in the rooms of the given ward.
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr'); const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const PROP = 'bedManagement.sqlGet.patientListForAdmissionLocation'
const OLD = /INNER JOIN location l on blm\.location_id = l\.location_id and l\.name = \$\{location_name\}/
const NEW = 'INNER JOIN location l on blm.location_id = l.location_id and (l.name = ${location_name} or l.parent_location in (select pl.location_id from location pl where pl.name = ${location_name} and pl.retired = 0))'
;(async () => {
  await emr.post(B + '/systemsetting', {})
  const gp = (JSON.parse((await emr.get(B + '/systemsetting?q=' + PROP + '&v=custom:(uuid,property,value)')).body).results || []).find(x => x.property === PROP)
  if (!gp) return console.log('missing')
  if (gp.value.includes(NEW)) return console.log('already')
  if (!OLD.test(gp.value)) return console.log('pattern not found')
  const r = await emr.post(B + '/systemsetting/' + gp.uuid, { value: gp.value.replace(OLD, NEW) })
  console.log('patched', r.statusCode || r.status)
})().catch(e => console.log('ERR', e.message))
