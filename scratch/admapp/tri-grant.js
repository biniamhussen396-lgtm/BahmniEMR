require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr')
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const DRY = process.argv[2] !== 'apply'
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
const NEW = [
  ['app:homeTriage:centralTriage', 'Triage page: Central Triage button (#/crSearch, new central triage patient)'],
  ['app:homeTriage:emergencyTriage', 'Triage page: Emergency Triage button (#/erSearch, new ER triage patient)']
]
async function all(res, rep) {
  let out = [], s = 0
  for (;;) {
    const r = j((await emr.get(`${B}/${res}?v=${rep}&limit=100&startIndex=${s}`)).body)
    const x = r.results || []; out = out.concat(x)
    if (!(r.links || []).some(l => l.rel === 'next') || !x.length) return out
    s += x.length
  }
}
;(async () => {
  await emr.post(B + '/systemsetting', {})
  let privs = await all('privilege', 'custom:(uuid,name)')
  const byName = n => privs.find(p => p.name.toLowerCase() === n.toLowerCase())
  for (const [n, d] of NEW) {
    if (byName(n)) { console.log('exists', n); continue }
    console.log((DRY ? 'would create ' : 'create ') + n)
    if (!DRY) { const r = await emr.post(B + '/privilege', { name: n, description: d }); console.log(' ->', r.statusCode || r.status) }
  }
  if (!DRY) privs = await all('privilege', 'custom:(uuid,name)')
  const roles = await all('role', 'custom:(uuid,name,privileges:(uuid,name))')
  for (const r of roles) {
    const names = (r.privileges || []).map(p => p.name)
    if (!(names.includes('app:homeTriage') || r.name === 'System Developer')) continue
    const add = NEW.map(x => x[0]).filter(n => !names.some(m => m.toLowerCase() === n.toLowerCase()))
    if (!add.length) { console.log('ok   ', r.name); continue }
    console.log((DRY ? 'would grant ' : 'grant ') + r.name + ': ' + add.join(', '))
    if (DRY) continue
    const uuids = (r.privileges || []).map(p => p.uuid).concat(add.map(n => byName(n).uuid))
    const res = await emr.post(B + '/role/' + r.uuid, { privileges: uuids })
    console.log(' ->', res.statusCode || res.status)
  }
})().catch(e => console.log('ERR', e.message))
