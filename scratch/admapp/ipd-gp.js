// Hide patients who are admitted AND in a bed from the Clinical app queues (they are worked in the InPatient app).
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr')
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const MODE = process.argv[2] || 'dry'
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
const GPS = ['activePatientsByProvider', 'activePatients', 'activeTriagedPatients', 'ProviderLinkage', 'LinkedPatients', 'dtpCases',
  'notifyPatientsWithLabResults', 'notifyPatientsWithRadiologyResults', 'notifyPatientsWithPathologyResults'].map(x => 'emrapi.sqlSearch.' + x)
const MARK = '/* bmh: admitted patients with a bed are shown only in the InPatient app */'
const CLAUSE = `\n  AND NOT EXISTS (${MARK} SELECT 1 FROM bed_patient_assignment_map bmh_bed WHERE bmh_bed.patient_id = v.patient_id AND bmh_bed.date_stopped IS NULL AND bmh_bed.voided = 0)`
function patch(sql) {
  if (sql.includes(MARK)) return null
  if (!/\bfrom\s+visit\s+v\b/i.test(sql)) throw new Error('no "from visit v"')
  let s = sql.replace(/[\s;]+$/, '')
  const m = /\s(group\s+by|order\s+by)\s[^()]*$/i.exec(s)
  if (m) s = s.slice(0, m.index) + CLAUSE + '\n' + s.slice(m.index + 1)
  else s = s + CLAUSE
  if (!/\bwhere\b/i.test(s.slice(0, s.indexOf(CLAUSE)))) throw new Error('no WHERE before clause')
  return s + ';'
}
;(async () => {
  await emr.post(B + '/systemsetting', {})
  for (const g of GPS) {
    const r = j((await emr.get(B + '/systemsetting?q=' + g + '&v=custom:(uuid,property,value)')).body).results || []
    const gp = r.find(x => x.property === g)
    if (!gp) { console.log('missing ', g); continue }
    let nv
    try { nv = patch(gp.value || '') } catch (e) { console.log('SKIP    ', g, e.message); continue }
    if (nv === null) { console.log('already ', g); continue }
    if (MODE === 'show') { console.log('----', g, '\n' + nv.slice(-500)) }
    if (MODE !== 'apply') { console.log('would patch', g); continue }
    const res = await emr.post(B + '/systemsetting/' + gp.uuid, { value: nv })
    console.log('patched ', g, res.statusCode || res.status)
  }
})().catch(e => console.log('ERR', e.message))
