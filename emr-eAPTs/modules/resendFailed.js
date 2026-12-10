/**
 * Prescriptions whose LAST attempt failed (eAPTs will not retry these by itself).
 *
 *   node modules/resendFailed.js                         list them (nothing is sent)
 *   node modules/resendFailed.js --send 329259,005387    send only these card numbers
 *   node modules/resendFailed.js --send-all              send all of them
 *
 * Sending goes through the running eAPTs (POST /fetch-single, force=false), one at a time,
 * so the same drug check, sponsor check and "already in Dagu" check apply. Credit patients
 * without a sponsor and drugs not in Dagu are held, not sent.
 */
const path = require('path')
const http = require('http')
const LEDGER = path.resolve(__dirname, '../sent-prescriptions.json')

function lastFailed() {
  const s = JSON.parse(require('fs').readFileSync(LEDGER, 'utf8'))
  const a = Array.isArray(s) ? s : Object.values(s)
  const last = {}
  a.filter(x => x.encounterUuid && x.sentAt).sort((x, y) => (x.sentAt < y.sentAt ? -1 : 1)).forEach(x => { last[x.encounterUuid] = x })
  return Object.values(last).filter(x => x.status === 'failed').sort((x, y) => (x.sentAt < y.sentAt ? -1 : 1))
}

function post(body) {
  return new Promise((resolve) => {
    const data = JSON.stringify(body)
    const req = http.request({ host: '127.0.0.1', port: 3005, path: '/fetch-single', method: 'POST', timeout: 120000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      let b = ''; res.on('data', c => { b += c }); res.on('end', () => { try { resolve(JSON.parse(b)) } catch (e) { resolve({ success: false, error: 'HTTP ' + res.statusCode }) } })
    })
    req.on('error', e => resolve({ success: false, error: e.message }))
    req.on('timeout', () => { req.destroy(); resolve({ success: false, error: 'timeout' }) })
    req.end(data)
  })
}

;(async () => {
  const list = lastFailed()
  const i = process.argv.indexOf('--send')
  const cards = i > 0 ? String(process.argv[i + 1] || '').split(',').map(s => s.trim()).filter(Boolean) : null
  const all = process.argv.includes('--send-all')
  if (!cards && !all) {
    console.log('prescriptions whose last attempt failed: ' + list.length + '  (nothing sent)')
    list.forEach((x, n) => console.log(String(n + 1).padStart(3) + '. ' + x.sentAt.slice(0, 10) + '  card ' + x.cardNumber + '  ' + (x.patientName || '') + '  | ' + (x.drugNames || []).join('; ').slice(0, 90)))
    return
  }
  const todo = all ? list : list.filter(x => cards.includes(String(x.cardNumber)))
  console.log('sending ' + todo.length + ' prescription(s)...')
  let ok = 0, held = 0, bad = 0
  for (const x of todo) {
    const r = await post({ encounterUuid: x.encounterUuid, force: false })
    const first = (r.results && r.results[0]) || {}
    const isHeld = /^Not sent/.test(first.error || r.error || '')
    if (r.success) ok++; else if (isHeld) held++; else bad++
    console.log((r.success ? 'SENT ' : isHeld ? 'HELD ' : 'FAIL ') + 'card ' + x.cardNumber + '  ' + (r.success ? 'Dagu #' + (r.prescriptionId || first.prescriptionId || 'OK') : (first.error || r.error || r.message || '')).slice(0, 140))
  }
  console.log('done: sent ' + ok + ', held ' + held + ', failed ' + bad)
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
