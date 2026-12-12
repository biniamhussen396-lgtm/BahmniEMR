// InPatient (ADT) tabs: show the patient's full name (given + middle + family).
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr')
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const MODE = process.argv[2] || 'dry'
const GPS = ['patientsToAdmit', 'admittedPatients', 'patientsToTransfer', 'patientsToAppoint', 'patientsToDischarge', 'patientsToRefer',
  'ipdPatientsWithLabResults', 'ipdPatientsWithRadiologyResults', 'ipdPatientsWithPathologyResults'].map(x => 'emrapi.sqlSearch.' + x)
  .concat(['emrapi.sqlGet.wardsListDetails', 'bedManagement.sqlGet.patientListForAdmissionLocation'])
const FULLEXPR = "concat_ws(' ', nullif(trim(pn.given_name), ''), nullif(trim(pn.middle_name), ''), nullif(trim(pn.family_name), ''))"
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
;(async () => {
  await emr.post(B + '/systemsetting', {})
  for (const g of GPS) {
    const r = j((await emr.get(B + '/systemsetting?q=' + g + '&v=custom:(uuid,property,value)')).body).results || []
    const gp = r.find(x => x.property === g)
    if (!gp) { console.log('missing ', g); continue }
    const v = gp.value || ''
    // the first "... as name" in the select list
    if (v.includes(FULLEXPR)) { console.log('already ', g); continue }
    const m = /(concat\s*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))(\s+as\s+(["'`]?)name\3)/i.exec(v)
    if (!m) { console.log('NO NAME ', g); continue }
    if (!/\bpn\.given_name\b/.test(m[1])) { console.log('SKIP alias', g, m[0]); continue }
    const nv = v.slice(0, m.index) + FULLEXPR + m[2] + v.slice(m.index + m[0].length)
    console.log((MODE === 'apply' ? 'patch ' : 'would  ') + g + '  |  ' + m[0].replace(/\s+/g, ' '))
    if (MODE === 'apply') { const res = await emr.post(B + '/systemsetting/' + gp.uuid, { value: nv }); console.log('   ->', res.statusCode || res.status) }
  }
})().catch(e => console.log('ERR', e.message))
