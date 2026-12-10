/**
 * Load the pharmacy's choices from the review spreadsheet (drug-review.csv) into item-unit-mapping.json.
 * CHOICE column: 1-6 (= candidate number) or a full Dagu item-unit id. Blank rows are skipped.
 *   node modules/drugReviewImport.js /app/drug-review.csv            dry run (shows what would be mapped)
 *   node modules/drugReviewImport.js /app/drug-review.csv --apply    save
 * Nothing is written to Dagu.
 */
const path = require('path'); require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs'); const ium = require('./itemUnitMapping')
const file = process.argv[2] || path.resolve(__dirname, '../drug-review.csv')
const APPLY = process.argv.includes('--apply')
function parseCsv(text) {
  const rows = []; let row = []; let f = ''; let q = false
  text = text.replace(/^﻿/, '')
  const sep = (text.split(/\r?\n/)[0].split(';').length > text.split(/\r?\n/)[0].split(',').length) ? ';' : ','
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++ } else q = false } else f += ch }
    else if (ch === '"') q = true
    else if (ch === sep) { row.push(f); f = '' }
    else if (ch === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = '' }
    else f += ch
  }
  if (f || row.length) { row.push(f); rows.push(row) }
  return rows
}
;(async () => {
  const rows = parseCsv(fs.readFileSync(file, 'utf8'))
  const h = rows.shift().map(x => x.trim().toLowerCase())
  const iId = h.indexOf('openmrs_id'), iName = h.indexOf('openmrs_drug'), iChoice = h.findIndex(x => x.startsWith('choice'))
  if (iId < 0 || iChoice < 0) throw new Error('columns openmrs_id / CHOICE not found - keep the header row as it was')
  const known = await ium.knownSet(true)
  let ok = 0, bad = 0, skip = 0
  for (const r of rows) {
    const id = String(r[iId] || '').trim().toLowerCase(); const choice = String(r[iChoice] || '').trim()
    if (!id || !choice) { skip++; continue }
    let g = choice.toLowerCase()
    if (/^[1-6]$/.test(choice)) g = String(r[h.indexOf('c' + choice + '_dagu_id')] || '').trim().toLowerCase()
    const label = /^[1-6]$/.test(choice) ? r[h.indexOf('c' + choice + '_dagu_item')] : g
    if (!/^[0-9a-f-]{36}$/.test(g) || !known.has(g)) { bad++; console.log('SKIP  ' + r[iName] + '  -> "' + choice + '" is not a Dagu item'); continue }
    if (APPLY) await ium.set(id, g, r[iName])
    ok++; console.log((APPLY ? 'MAPPED ' : 'would map ') + r[iName] + '  ->  ' + label)
  }
  console.log(`\n${APPLY ? 'saved' : 'dry run'}: ${ok} mapped, ${bad} invalid, ${skip} left blank`)
  await require('./daguKeys').pool.end()
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
