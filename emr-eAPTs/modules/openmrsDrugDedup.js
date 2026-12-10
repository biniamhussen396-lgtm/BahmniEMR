/**
 * Find duplicate drugs in OpenMRS and RETIRE the extra copies (never deletes; old orders keep working).
 *
 * Duplicate = same concept + same strength (numbers and units) + same dosage form.
 * Kept per group: the copy with the most orders; tie -> one that can be sent to Dagu; tie -> oldest.
 *
 *   node modules/openmrsDrugDedup.js            dry run: report only  (/app/drug-dedup-report.txt)
 *   node modules/openmrsDrugDedup.js --apply    retire the extra copies (list saved to /app/drug-dedup-retired.json)
 *   node modules/openmrsDrugDedup.js --undo     un-retire everything retired by --apply
 *
 * Input: /app/openmrs-drugs-full.tsv (export from the OpenMRS database, see instructions).
 */
const path = require('path'); require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs'); const request = require('requestretry')
const OPENMRS = 'http://openmrs:8080/openmrs/ws/rest/v1'
const TSV = path.resolve(__dirname, '../openmrs-drugs-full.tsv')
const REPORT = path.resolve(__dirname, '../drug-dedup-report.txt')
const DONE = path.resolve(__dirname, '../drug-dedup-retired.json')
const auth = 'Basic ' + Buffer.from(process.env.EMRUserName + ':' + process.env.EMRPassword).toString('base64')
const call = (method, url, body) => new Promise((resolve) => request({ url, method, json: true, body, headers: { Authorization: auth }, maxAttempts: 1, timeout: 30000 },
  (err, res, b) => resolve(err ? { status: 0, error: err.message } : { status: res.statusCode, body: b })))

function sig(s) {
  const t = String(s || '').toLowerCase().replace(/\([^)]*\)\s*$/, '').replace(/\bin\s*$/, '').replace(/\bgm\b/g, 'g').replace(/µg/g, 'mcg').replace(/,/g, '')
  const out = new Set(); const re = /(\d+(?:\.\d+)?)\s*(mg|mcg|g|iu|ml|%|units?|u|lac)(?![a-z])/g; let m
  while ((m = re.exec(t))) out.add(Number(m[1]) + (m[2].startsWith('unit') || m[2] === 'u' ? 'iu' : m[2]))
  if (/\/\s*\d*\s*ml/.test(t)) out.add('per-ml')
  return [...out].sort().join(',')
}
function form(s) {
  const t = String(s || '').toLowerCase()
  if (/inj|ampoule|vial/.test(t)) return 'inj'
  if (/suppositor/.test(t)) return 'supp'
  if (/pessar|vaginal/.test(t)) return 'vag'
  if (/inhal|aerosol/.test(t)) return 'inh'
  if (/cream|ointment|gel\b|lotion/.test(t)) return 'topical'
  if (/drop/.test(t)) return 'drops'
  if (/syrup|susp|elixir|oral solution|liquid/.test(t)) return 'liquid'
  if (/caps/.test(t)) return 'capsule'
  if (/tab/.test(t)) return 'tablet'
  if (/\/\s*\d+\s*ml/.test(t)) return 'liquid'
  return t.trim()
}

;(async () => {
  const mode = process.argv.includes('--apply') ? 'apply' : process.argv.includes('--undo') ? 'undo' : 'dry'
  if (mode === 'undo') {
    const list = JSON.parse(fs.readFileSync(DONE, 'utf8'))
    for (const d of list) { const r = await call('POST', `${OPENMRS}/drug/${d.uuid}`, { retired: false }); console.log(r.status < 300 ? 'restored' : 'FAILED ' + r.status, d.name) }
    return
  }
  const drugs = []
  for (const line of fs.readFileSync(TSV, 'utf8').split(/\r?\n/).slice(1)) {
    const c = line.split('\t'); if (c.length < 9) continue
    const [id, uuid, name, strength, df, concept, retired, orders, dagu, created] = c
    if (retired === '1') continue
    drugs.push({ id: +id, uuid, name, strength: strength === 'NULL' ? '' : strength, df: df === 'NULL' ? '' : df, concept, orders: +orders || 0, dagu: dagu === 'NULL' ? '' : dagu.toLowerCase(), created })
  }
  let sendable = new Set()
  try {
    const ium = require('./itemUnitMapping'); const known = await ium.knownSet(true); const maps = ium.load()
    for (const d of drugs) { const k = (d.dagu || d.uuid).toLowerCase(); if (known.has(k) || maps[k]) sendable.add(d.uuid) }
    await require('./daguKeys').pool.end()
  } catch (e) { console.log('(could not check Dagu: ' + e.message + ')') }
  const groups = new Map()
  for (const d of drugs) {
    const main = String(d.name).replace(/\s+in\s+\([^)]*\)\s*$/i, '')
    const s = sig(main + ' ' + d.strength)
    if (!s) continue                                        // no strength -> never treated as duplicate
    const key = d.concept + '|' + s + '|' + form(d.df || d.name)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(d)
  }
  const dups = [...groups.values()].filter(g => g.length > 1)
  const toRetire = []; const lines = []
  for (const g of dups) {
    g.sort((a, b) => b.orders - a.orders || sendable.has(b.uuid) - sendable.has(a.uuid) || a.id - b.id)
    const keep = g[0]
    lines.push(`KEEP    ${keep.name} | ${keep.strength} | ${keep.df} | orders ${keep.orders}${sendable.has(keep.uuid) ? ' | to Dagu' : ''}`)
    for (const d of g.slice(1)) {
      lines.push(`retire  ${d.name} | ${d.strength} | ${d.df} | orders ${d.orders}${sendable.has(d.uuid) ? ' | to Dagu' : ''}`)
      toRetire.push({ uuid: d.uuid, name: d.name, keep: keep.name, keepUuid: keep.uuid })
    }
    lines.push('')
  }
  fs.writeFileSync(REPORT, `active drugs: ${drugs.length} | duplicate groups: ${dups.length} | to retire: ${toRetire.length}\n\n` + lines.join('\n'))
  console.log(`active drugs: ${drugs.length} | duplicate groups: ${dups.length} | copies to retire: ${toRetire.length} | report: ${REPORT}`)
  if (mode !== 'apply') { console.log('dry run - nothing changed'); return }
  const done = fs.existsSync(DONE) ? JSON.parse(fs.readFileSync(DONE, 'utf8')) : []
  let ok = 0
  for (const d of toRetire) {
    const r = await call('DELETE', `${OPENMRS}/drug/${d.uuid}?reason=${encodeURIComponent('Duplicate of ' + d.keep)}`)
    if (r.status >= 200 && r.status < 300) { ok++; done.push({ ...d, retiredAt: new Date().toISOString() }) } else console.log('FAILED', r.status, d.name, JSON.stringify(r.body || r.error).slice(0, 150))
  }
  fs.writeFileSync(DONE, JSON.stringify(done, null, 2))
  console.log(`retired ${ok}/${toRetire.length} (undo: node modules/openmrsDrugDedup.js --undo)`)
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
