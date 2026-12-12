require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr'); const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
;(async () => {
  await emr.post(B + '/systemsetting', {})
  const loc = JSON.parse((await emr.get(B + '/location?q=Labor Ward&v=custom:(uuid,name)')).body).results.find(l => l.name === 'Labor Ward')
  const qs = ['emrapi.sqlSearch.patientsToAdmit', 'emrapi.sqlSearch.admittedPatients', 'emrapi.sqlSearch.patientsToTransfer', 'emrapi.sqlSearch.patientsToAppoint',
    'emrapi.sqlSearch.patientsToDischarge', 'emrapi.sqlSearch.patientsToRefer', 'emrapi.sqlSearch.ipdPatientsWithLabResults', 'emrapi.sqlSearch.ipdPatientsWithPathologyResults',
    'emrapi.sqlGet.wardsListDetails', 'bedManagement.sqlGet.patientListForAdmissionLocation']
  for (const q of qs) {
    const r = await emr.get(B + '/bahmnicore/sql?q=' + q + '&location_uuid=' + loc.uuid + '&location_name=' + loc.name + '&visit_location_uuid=' + loc.uuid + '&provider_uuid=x')
    let rows; try { rows = JSON.parse(r.body) } catch (e) { rows = null }
    console.log(q.padEnd(56), Array.isArray(rows) ? rows.length + ' rows  e.g. ' + (rows[0] ? [rows[0].name || rows[0].Name, rows[0]['Admission Time'], rows[0]['Disposition Time'], rows[0].LastResult].filter(Boolean).join(' ; ') : '-') : 'ERR ' + String(r.body).slice(0, 160))
  }
})().catch(e => console.log('ERR', e.message))
