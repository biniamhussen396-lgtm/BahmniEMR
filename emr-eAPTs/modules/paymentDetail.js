/**
 * Payment Detail for Dagu (the child payment type under Credit / Free).
 *
 * Dagu stores the detail in du.patient.payment_type_id as a CHILD of common.payment_type:
 *   Credit (CRD): CBHI, Social Health Insurance, Agreement, Fee Waiver, Staff
 *   Free   (FR) : ANC + Delivery + PNC + NICU, Anti TB, ART and OI, Anti Malaria, Non - Profit,
 *                 SAM / MAM / Others, Other Free
 *
 * The OpenMRS patient's billing attributes (CreditType etc.) are matched to these by name and
 * by synonyms (payment-detail-synonyms.json beside .env can add more). Nothing here writes anywhere.
 */
const fs = require('fs')
const path = require('path')

const SYN_FILE = path.resolve(__dirname, '../payment-detail-synonyms.json')
// Dagu code -> words that mean it (lower case, matched as whole words / phrases)
const DEFAULT_SYNONYMS = {
  CHI: ['cbhi', 'community based health insurance', 'community health insurance'],
  SHI: ['social health insurance', 'shi', 'ehia'],
  AGR: ['agreement', 'contract', 'company', 'organization', 'organisation'],
  FEW: ['fee waiver', 'waiver', 'waived', 'indigent', 'poor'],
  STA: ['staff', 'employee', 'worker'],
  ANC: ['anc', 'delivery', 'pnc', 'nicu', 'maternal', 'maternity', 'antenatal', 'postnatal', 'mch'],
  TB: ['tb', 'anti tb', 'tuberculosis'],
  ART: ['art', 'hiv', 'oi', 'art and oi', 'pmtct'],
  MA: ['malaria', 'anti malaria'],
  NP: ['non profit', 'non - profit', 'nonprofit', 'ngo'],
  SAM: ['sam', 'mam', 'malnutrition', 'nutrition'],
  OTF: ['other free', 'other'],
}
// attributes that are never a payment detail
const IGNORE_ATTR = /reference number|phone|name|address|card|birth|occupation|education|caste|relation|email|uan/i
const TTL_MS = 10 * 60 * 1000
let cache = null
let cacheAt = 0

function synonyms() {
  try { return Object.assign({}, DEFAULT_SYNONYMS, JSON.parse(fs.readFileSync(SYN_FILE, 'utf8'))) } catch (e) { return DEFAULT_SYNONYMS }
}
// placeholder / broken values seen in this OpenMRS (never real billing data)
const isJunk = (v) => v == null || typeof v === 'object' || /^\s*$|^(n\/a|na|none|null|undefined|-)$|\[object object\]|who trauma complete chart json/i.test(String(v).trim())
const norm = (s) => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' '

// all active child payment types of Credit and Free, with their parent's code
async function children() {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache
  const r = await require('./daguKeys').pool.query(`
    select c.id, c.name, c.code, lower(c.rowguid::text) rowguid, p.code parent_code, p.id parent_id, lower(p.rowguid::text) parent_rowguid
    from common.payment_type c join common.payment_type p on p.id = c.parent_payment_type_id
    where coalesce(c.is_active, true) and p.code in ('CRD', 'FR')`)
  cache = r.rows
  cacheAt = Date.now()
  return cache
}

/**
 * parentCode: 'CRD' or 'FR'. attrs: { attributeTypeName: displayValue } from OpenMRS.
 * Returns the matching Dagu child {id, name, code, rowguid, parent_id} or null.
 * Free with no recognisable reason -> 'Other Free' (Dagu requires a detail for Free).
 */
async function resolve(parentCode, attrs) {
  const kids = (await children()).filter(k => k.parent_code === parentCode)
  if (!kids.length) return null
  const syn = synonyms()
  // read only the attribute that belongs to this payment type (a Free patient can still carry an
  // old CreditType and vice versa); fall back to all billing attributes if it is missing
  const own = parentCode === 'CRD' ? /^credit ?type$/i : /^free ?payment ?details?$|free.*(type|reason|detail)/i
  let entries = Object.entries(attrs || {}).filter(([k, v]) => !isJunk(v) && !IGNORE_ATTR.test(k))
  const mine = entries.filter(([k]) => own.test(k))
  if (mine.length) entries = mine
  else entries = entries.filter(([k]) => !/credit ?company/i.test(k))
  const values = entries
    .filter(([, v]) => !/^(cash|credit|free|by cash)$/i.test(String(v).trim()))
    .map(([, v]) => norm(v))
  // 1) exact name match, 2) synonym phrase match; most specific (longest) phrase wins
  let best = null
  for (const k of kids) {
    const phrases = [k.name, ...(syn[k.code] || [])].map(norm)
    for (const v of values) {
      for (const p of phrases) {
        if (p.trim() && v.includes(p) && (!best || p.length > best.len)) best = { kid: k, len: p.length }
      }
    }
  }
  if (best) return best.kid
  if (parentCode === 'FR') return kids.find(k => k.code === 'OTF') || null
  return null
}

module.exports = { resolve, children, isJunk }

if (require.main === module) {
  // node modules/paymentDetail.js "CBHI"   -> shows what a value would map to
  require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
  ;(async () => {
    const v = process.argv.slice(2).join(' ')
    for (const pc of ['CRD', 'FR']) {
      const r = await resolve(pc, pc === 'CRD' ? { CreditType: v } : { FreePaymentDetails: v })
      console.log(pc + ': "' + v + '" -> ' + (r ? r.name + ' (' + r.id + ')' : 'no match'))
    }
    console.log('Dagu details:', (await children()).map(k => k.parent_code + '/' + k.name).join(', '))
    await require('./daguKeys').pool.end()
  })().catch(e => { console.error('ERROR', e.message); process.exit(1) })
}
