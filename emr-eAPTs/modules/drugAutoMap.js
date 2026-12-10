/**
 * Match the whole OpenMRS drug list to this Dagu's item units (eAPTs-side only; Dagu is not changed).
 *
 *   node modules/drugAutoMap.js            dry run: report what would be mapped and what needs review
 *   node modules/drugAutoMap.js --apply    also save the exact matches to item-unit-mapping.json
 *
 * Exact match = same product name, same strength numbers, compatible dosage form, among Dagu's
 * facility-default item units, and only one distinct Dagu product/strength/form left. Everything
 * else is listed for review (top 3 candidates). Existing mappings are never overwritten.
 * Report: /app/drug-automap-report.txt
 */
const path = require('path'); require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const fs = require('fs')
const emr = require('./emr'); const ium = require('./itemUnitMapping')
const pool = require('./daguKeys').pool
const APPLY = process.argv.includes('--apply')
const OPENMRS = 'http://openmrs:8080/openmrs/ws/rest/v1'
const REPORT = path.resolve(__dirname, '../drug-automap-report.txt')

const words = (s) => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z]+/g, ' ').split(' ').filter(w => w.length > 2)
const STOP = new Set(['tablet', 'tablets', 'tab', 'capsule', 'capsules', 'cap', 'syrup', 'suspension', 'oral', 'injection', 'solution', 'powder', 'for', 'and', 'with', 'in', 'mg', 'ml', 'iu', 'mcg', 'gm', 'sachet', 'sachets', 'ampoule', 'vial', 'cream', 'ointment', 'drop', 'drops', 'elixir', 'enteric', 'coated', 'dispersible', 'film', 'pack', 'each', 'hcl', 'sodium', 'potassium', 'acid', 'hydrochloride', 'ene'])
const SYN = { frusemide: 'furosemide', acetaminophen: 'paracetamol', amoxicilline: 'amoxicillin', azithromycine: 'azithromycin', clavulanate: 'clavulanic', cholecalciferol: 'vitamin', epinephrine: 'adrenaline', lignocaine: 'lidocaine', aspirin: 'acetylsalicylic', cetrizine: 'cetirizine', albuterol: 'salbutamol', frusemid: 'furosemide' }
const nameKey = (s) => [...new Set(words(s).filter(w => !STOP.has(w)).map(w => SYN[w] || w))].sort().join(' ')
function sig(s) {
  const t = String(s || '').toLowerCase().replace(/\bgm\b/g, 'g').replace(/µg/g, 'mcg').replace(/,/g, '.')
  const out = new Set()
  const re = /(\d+(?:\.\d+)?)\s*(mg|mcg|g|iu|ml|%|units?|u)(?![a-z])/g
  let m
  while ((m = re.exec(t))) out.add(Number(m[1]) + (m[2].startsWith('unit') || m[2] === 'u' ? 'iu' : m[2]))
  if (/\/\s*\d*\s*ml/.test(t)) out.add('per-ml')
  return [...out].sort().join(',')
}
const isEc = (s) => /enteric|\bec\b|gastro.?resist/i.test(String(s || ''))
const nums = (s) => [...new Set((String(s || '').match(/\d+(\.\d+)?/g) || []).map(Number))].sort((a, b) => a - b).join(',')
function form(s) {
  const t = String(s || '').toLowerCase()
  if (/inj|ampoule|vial|iv\b|im\b/.test(t)) return 'inj'
  if (/suppositor|rectal/.test(t)) return 'supp'
  if (/pessar|vaginal/.test(t)) return 'vag'
  if (/inhal|nebul|aerosol|puff/.test(t)) return 'inh'
  if (/syrup|susp|elixir|oral (liquid|solution)|\/\s*\d+\s*ml|drop/.test(t)) return 'liquid'
  if (/cream|ointment|gel\b/.test(t)) return 'topical'
  if (/caps?ule|\bcap\b/.test(t)) return 'capsule'
  if (/tab/.test(t)) return 'tablet'
  return ''
}
// split "Prednisolone-5 mg in (Tablet)" -> strength part "Prednisolone-5 mg", pack "Tablet"
function parseOpenmrs(d) {
  const full = [d.name, d.strength].filter(Boolean).join(' ')
  const m = full.match(/^(.*?)\s+in\s+\(([^)]*)\)\s*$/i)
  const main = m ? m[1] : full
  const pack = m ? m[2] : ''
  return { label: full, key: nameKey(main), n: nums(main), s: sig(main), ec: isEc(full), f: form(main + ' ' + pack + ' ' + (d.dosageForm || '')) }
}

// Preferred source: TSV exported from OpenMRS with the same itemUnitId the prescription SQL sends
// (COALESCE(eapts_drug_mapping.dagu_item_uuid, drug.uuid)): item_unit_id, name, strength, form, retired
const TSV = path.resolve(__dirname, '../openmrs-drugs.tsv')
function tsvDrugs() {
  if (!fs.existsSync(TSV)) return null
  const out = []
  for (const line of fs.readFileSync(TSV, 'utf8').split(/\r?\n/)) {
    const c = line.split('\t')
    if (c.length < 2 || !/^[0-9a-f-]{36}$/i.test(c[0].trim())) continue
    out.push({ uuid: c[0].trim().toLowerCase(), name: c[1], strength: c[2] && c[2] !== 'NULL' ? c[2] : '', dosageForm: c[3] && c[3] !== 'NULL' ? c[3] : '', retired: c[4] === '1' })
  }
  const seen = new Set()
  return out.filter(d => (seen.has(d.uuid) ? false : seen.add(d.uuid)))
}

async function openmrsDrugs() {
  const t = tsvDrugs()
  if (t) { console.log('source: ' + TSV + ' (' + t.length + ' drugs)'); return t }
  const out = []
  for (let start = 0; ; start += 100) {
    const r = await emr.get(`${OPENMRS}/drug?v=custom:(uuid,name,strength,retired,dosageForm:(display))&limit=100&startIndex=${start}`)
    const b = typeof r.body === 'string' ? JSON.parse(r.body) : r.body
    const res = (b && b.results) || []
    res.forEach(x => out.push({ uuid: x.uuid.toLowerCase(), name: x.name, strength: x.strength, retired: x.retired, dosageForm: x.dosageForm && x.dosageForm.display }))
    if (res.length < 100) break
  }
  return out
}

;(async () => {
  const [drugs, dagu] = await Promise.all([openmrsDrugs(), pool.query(`
    select iu.id, iu.rowguid::text g, p.name product, st.name strength, d.name dosage, u.name unit
    from item.item_unit iu join item.item i on i.id = iu.item_id join item.product p on p.id = i.product_id
    left join item.strength st on st.id = i.strength_id left join item.dosage d on d.id = i.dosage_id
    left join item.unit u on u.id = iu.unit_id
    where coalesce(iu.is_default_facility,false) and coalesce(iu.is_active,true) and coalesce(i.is_active,true)
    order by iu.id`)])
  const known = await ium.knownSet(true)
  const maps = ium.load()
  const uu = new Set(drugs.map(d => d.uuid))
  const mk = Object.keys(maps)
  const hit = mk.filter(k => uu.has(k)).length
  console.log(`check: ${hit}/${mk.length} existing drug mappings are found in the drug list`)
  if (mk.length && hit === 0) throw new Error('the drug list does not use the itemUnitId the prescriptions send; stopping without changes')
  const byKey = new Map()
  for (const x of dagu.rows) {
    const label = [x.product, x.strength, x.dosage].filter(Boolean).join(' ')
    const e = { g: x.g, label, unit: x.unit || '', key: nameKey(x.product), n: nums(x.strength || x.product), s: sig((x.strength || '') + ' ' + x.product), ec: isEc(label), f: form(label + ' ' + (x.unit || '')) }
    if (!byKey.has(e.key)) byKey.set(e.key, [])
    byKey.get(e.key).push(e)
  }
  const active = drugs.filter(d => !d.retired)
  const todo = active.filter(d => !known.has(d.uuid) && !maps[d.uuid])
  const exact = []; const review = []
  for (const d of todo) {
    const o = parseOpenmrs(d)
    let c = (byKey.get(o.key) || []).filter(x => o.s && x.s === o.s && x.ec === o.ec)
    let why = ''
    if (o.f) c = c.filter(x => x.f === o.f)
    else if (o.s.includes('per-ml')) { why = 'liquid with no form in OpenMRS'; c = [] }
    else {
      c = c.filter(x => x.f === 'tablet' || x.f === 'capsule')
      if (new Set(c.map(x => x.f)).size > 1) { why = 'tablet or capsule? (no form in OpenMRS)'; c = [] }
    }
    const distinct = [...new Map(c.map(x => [x.key + '|' + x.n + '|' + x.f + '|' + x.unit.toLowerCase().replace(/\s+/g, ''), x])).values()]
    if (o.key && o.s && distinct.length === 1) exact.push({ d, o, x: distinct[0] })
    else {
      const main = (o.key.split(' ').sort((a, b) => b.length - a.length)[0]) || ''
      const loose = []
      if (main) for (const [k, list] of byKey) if (k.split(' ').includes(main)) loose.push(...list)
      const rank = (x) => (x.s === o.s ? 8 : 0) + (x.n === o.n ? 4 : 0) + (o.f && x.f === o.f ? 2 : 0) + (x.key === o.key ? 1 : 0)
      const cand = [...new Map(loose.map(x => [x.g, x])).values()].sort((a, b) => rank(b) - rank(a))
      const top = cand.slice(0, 6)
      review.push({ d, o, why: why || (!o.s ? 'no strength in OpenMRS name' : distinct.length > 1 ? 'several forms/pack sizes match' : 'no exact Dagu match'), top })
    }
  }
  const lines = []
  lines.push(`OpenMRS drugs: ${drugs.length} (active ${active.length}) | already in Dagu: ${active.filter(d => known.has(d.uuid)).length} | already mapped: ${active.filter(d => maps[d.uuid]).length}`)
  lines.push(`to match: ${todo.length} | exact: ${exact.length} | need review: ${review.length}`)
  lines.push('', '== EXACT MATCHES ' + (APPLY ? '(saved)' : '(dry run, not saved)'))
  for (const e of exact) lines.push(`  ${e.o.label}  ->  ${e.x.label} [${e.x.unit}]  ${e.x.g}`)
  lines.push('', '== NEED REVIEW (map with: node modules/itemUnitMapping.js <openmrsId> <daguId> "name")')
  for (const r of review) {
    lines.push(`  ${r.o.label}   (${r.d.uuid})  - ${r.why}`)
    r.top.slice(0, 3).forEach(x => lines.push(`      ? ${x.g}  ${x.label} [${x.unit}]`))
  }
  if (process.argv.includes('--csv')) {
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'
    const head = ['openmrs_id', 'openmrs_drug', 'openmrs_form', 'why', 'CHOICE (1-6 or Dagu id, blank = skip)']
    for (let i = 1; i <= 6; i++) head.push('c' + i + '_dagu_id', 'c' + i + '_dagu_item')
    const rows = [head.map(q).join(',')]
    for (const r of review) {
      const row = [r.d.uuid, r.o.label, r.d.dosageForm || '', r.why, '']
      for (let i = 0; i < 6; i++) { const x = r.top[i]; row.push(x ? x.g : '', x ? x.label + ' [' + x.unit + ']' : '') }
      rows.push(row.map(q).join(','))
    }
    const CSV = path.resolve(__dirname, '../drug-review.csv')
    fs.writeFileSync(CSV, '\ufeff' + rows.join('\r\n') + '\r\n')
    console.log('review spreadsheet: ' + CSV + ' (' + review.length + ' drugs)')
  }
  if (APPLY) for (const e of exact) await ium.set(e.d.uuid, e.x.g, e.o.label)
  fs.writeFileSync(REPORT, lines.join('\n') + '\n')
  console.log(lines.slice(0, 2).join('\n'))
  console.log('exact matches ' + (APPLY ? 'SAVED' : 'not saved (dry run)') + ' | full report: ' + REPORT)
  await pool.end()
})().catch(e => { console.error('ERROR', e.message); process.exit(1) })
