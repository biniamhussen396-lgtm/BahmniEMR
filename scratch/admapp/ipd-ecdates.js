// InPatient ward lists: show dates in Ethiopian local time (UTC+3) with both Gregorian and Ethiopian calendar dates,
// e.g. "10 Dec 2026 09:08 PM | EC 01/04/2019". The database stores UTC.
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const MODE = process.argv[2] || 'dry'
const GPS = ['emrapi.sqlGet.wardsListDetails', 'bedManagement.sqlGet.patientListForAdmissionLocation']
const MARK = "' | EC '"
// Ethiopian date (dd/mm/yyyy) of a DATE expression d, via day numbers: TO_DAYS(d) - 2796 = days since the Ethiopian era.
function ecDate(d) {
  const t = `(to_days(${d}) - 2796)`
  const r = `mod(${t}, 1461)`
  const n = `(mod(${r}, 365) + 365 * floor(${r} / 1460))`
  const y = `(4 * floor(${t} / 1461) + floor(${r} / 365) - floor(${r} / 1460))`
  return `concat(lpad(mod(${n}, 30) + 1, 2, '0'), '/', lpad(floor(${n} / 30) + 1, 2, '0'), '/', ${y})`
}
function both(x) {
  const local = `convert_tz(${x}, '+00:00', '+03:00')`
  return `concat(date_format(${local}, '%d %b %Y %h:%i %p'), ${MARK}, ${ecDate(`date(${local})`)})`
}
module.exports = { both, ecDate }
if (require.main !== module) return
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr')
if (MODE === 'sqltest') { console.log("select d, " + both('d') + " as shown from (select timestamp('2026-12-12 13:22:00') d union all select '2026-09-10 21:30:00' union all select '2026-09-10 20:59:00' union all select '2025-01-06 22:00:00' union all select '2027-09-11 12:00:00') x;"); return }
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
;(async () => {
  await emr.post(B + '/systemsetting', {})
  for (const g of GPS) {
    const r = j((await emr.get(B + '/systemsetting?q=' + g + '&v=custom:(uuid,property,value)')).body).results || []
    const gp = r.find(x => x.property === g)
    if (!gp) { console.log('missing ', g); continue }
    if (gp.value.includes(MARK)) { console.log('already ', g); continue }
    let n = 0
    const nv = gp.value.replace(/cast\(\s*date_format\(\s*([A-Za-z_][\w.]*)\s*,\s*(['"])[^'"]*\2\s*\)\s+as\s+char\s*\)/gi, (m, x) => { n++; return both(x) })
    console.log((MODE === 'apply' ? 'patch ' : 'would ') + g + ': ' + n + ' date column(s)')
    if (MODE === 'apply' && n) { const res = await emr.post(B + '/systemsetting/' + gp.uuid, { value: nv }); console.log('   ->', res.statusCode || res.status) }
  }
})().catch(e => console.log('ERR', e.message))
