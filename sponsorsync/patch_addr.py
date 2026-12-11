#!/usr/bin/env python3
"""Patch eAPTs: OpenMRS address -> Dagu woreda/kebele/house no, and CBHI agreed woreda -> Dagu CBHI sponsor.
Usage: patch_addr.py <emr-eAPTs folder>     (idempotent; refuses if an anchor is missing)"""
import io, re, sys, os
root = sys.argv[1]
def rd(p): return io.open(p, encoding='utf-8', newline='').read()
def wr(p, s): io.open(p, 'w', encoding='utf-8', newline='').write(s)
def nl(s): return '\r\n' if '\r\n' in s else '\n'
def sub1(s, pattern, repl, what):
    new, n = re.subn(pattern, repl, s, count=1, flags=re.S)
    if n != 1: sys.exit('ANCHOR NOT FOUND: ' + what)
    return new

# ---------- daguClient.js ----------
p = os.path.join(root, 'modules', 'daguClient.js'); s = rd(p); e = nl(s)
if 'function getPatientSponsors' not in s:
    s = sub1(s, r"(function getAdministrativeUnit\(\) \{\r?\n\s*return requestWithRetry\('GET', '/api/Patient/AdministrativeUnit'\);\r?\n\})",
             lambda m: m.group(1) + e + e + "function getPatientSponsors() {" + e + "  return requestWithRetry('GET', '/api/Patient/Sponsor');" + e + "}", 'daguClient getAdministrativeUnit')
    s = sub1(s, r"(\n  getAdministrativeUnit,)", lambda m: m.group(1) + e + "  getPatientSponsors,", 'daguClient export')
    wr(p, s); print('daguClient.js patched')
else: print('daguClient.js already patched')

# ---------- emr.js ----------
p = os.path.join(root, 'modules', 'emr.js'); s = rd(p); e = nl(s)
if 'function pickAddress' not in s:
    helper = e.join([
"// Preferred OpenMRS address. Bahmni (Ethiopia) address hierarchy: Region = stateProvince, Zone = countyDistrict,",
"// Woreda = address3 (older records: cityVillage), Kebele = address2, House No = address1, Dagu woreda id = address5.",
"function pickAddress(person) {",
"  const list = ((person && person.addresses) || []).filter(a => a && !a.voided);",
"  const a = list.find(x => x.preferred) || (person && person.preferredAddress) || list[0] || null;",
"  if (!a) return null;",
"  return {",
"    region: a.stateProvince || null,",
"    zone: a.countyDistrict || null,",
"    woreda: a.address3 || null,",
"    cityVillage: a.cityVillage || null,",
"    kebele: a.address2 || null,",
"    houseNumber: a.address1 || null,",
"    woredaUuid: a.address5 || null",
"  };",
"}", "", ""])
    s = sub1(s, r"(async function getPatientPaymentType\()", lambda m: helper + m.group(1), 'emr getPatientPaymentType')
    s = sub1(s, r"return \{ paymentTypeUuid, creditCompanyUuid, referenceNumber, paymentMethod, creditType, creditCompany: creditCompanyDisplay, attributes \};",
             "return { paymentTypeUuid, creditCompanyUuid, referenceNumber, paymentMethod, creditType, creditCompany: creditCompanyDisplay, attributes, address: pickAddress(person) };", 'emr return')
    wr(p, s); print('emr.js patched')
else: print('emr.js already patched')

# ---------- mapping.js ----------
p = os.path.join(root, 'modules', 'mapping.js'); s = rd(p); e = nl(s)
if 'async function applyPatientAddress' not in s:
    helpers = e.join([
"// ---- OpenMRS address -> Dagu woreda / kebele / house no; CBHI agreed woreda -> Dagu CBHI sponsor ----",
"// Dagu shows Region and Zone from the woreda, so a correct woreda id fills all three.",
"const PLACE_CACHE = { units: null, unitsAt: 0, sponsors: null, sponsorsAt: 0 };",
"const PLACE_CACHE_MS = 6 * 3600 * 1000;",
"const PLACE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;",
"function normPlace(s) {",
"  return String(s || '').toLowerCase().replace(/[\\u2019'`]/g, '')",
"    .replace(/\\b(regional state|region|zone|woreda|wereda|special|city administration|administration)\\b/g, ' ')",
"    .replace(/[^a-z0-9]+/g, ' ').replace(/\\bwollo\\b/g, 'wello').trim();",
"}",
"function isJunkValue(v) {",
"  const t = String(v == null ? '' : v).trim();",
"  if (!t || /^(n\\/?a|none|null|-|0)$/i.test(t)) return true;",
"  try { return !!require('./paymentDetail').isJunk(t); } catch (e) { return false; }",
"}",
"async function daguAdminUnits() {",
"  if (PLACE_CACHE.units && Date.now() - PLACE_CACHE.unitsAt < PLACE_CACHE_MS) return PLACE_CACHE.units;",
"  const r = await require('./daguClient').getAdministrativeUnit();",
"  const m = r && r.body && r.body.model;",
"  if (Array.isArray(m) && m.length) { PLACE_CACHE.units = m; PLACE_CACHE.unitsAt = Date.now(); }",
"  return PLACE_CACHE.units || [];",
"}",
"async function daguSponsorList() {",
"  if (PLACE_CACHE.sponsors && Date.now() - PLACE_CACHE.sponsorsAt < 3600 * 1000) return PLACE_CACHE.sponsors;",
"  const r = await require('./daguClient').getPatientSponsors();",
"  const m = r && r.body && r.body.model;",
"  if (Array.isArray(m)) { PLACE_CACHE.sponsors = m; PLACE_CACHE.sponsorsAt = Date.now(); }",
"  return PLACE_CACHE.sponsors || [];",
"}",
"/** Dagu woreda rowguid for an OpenMRS address (by name; region, then zone, settle duplicates), or null. */",
"async function resolveWoredaId(addr) {",
"  if (!addr) return null;",
"  const given = String(addr.woredaUuid || '').trim();",
"  if (PLACE_UUID_RE.test(given)) return given;",
"  const units = await daguAdminUnits();",
"  for (const cand of [addr.woreda, addr.cityVillage]) {",
"    if (isJunkValue(cand)) continue;",
"    const w = normPlace(cand);",
"    if (!w) continue;",
"    let m = units.filter(u => normPlace(u.woredaName) === w);",
"    if (m.length > 1 && addr.region) { const r = m.filter(u => normPlace(u.regionName) === normPlace(addr.region)); if (r.length) m = r; }",
"    if (m.length > 1 && addr.zone) { const z = m.filter(u => normPlace(u.zoneName) === normPlace(addr.zone)); if (z.length) m = z; }",
"    if (m.length > 1) { const raw = String(cand).trim().toLowerCase().replace(/\\s+/g, ' '); const x = m.filter(u => String(u.woredaName).trim().toLowerCase().replace(/\\s+/g, ' ') === raw); if (x.length) m = x; }",
"    if (m.length === 1) return m[0].woredaRowGuid;",
"  }",
"  return null;",
"}",
"/** Dagu CBHI sponsor for an OpenMRS CBHIAgreedWoreda (sponsor linked to that woreda, or named '<woreda> CBHI'), or null. */",
"async function resolveCbhiSponsor(woredaName) {",
"  if (isJunkValue(woredaName)) return null;",
"  const w = normPlace(woredaName);",
"  if (!w) return null;",
"  const list = (await daguSponsorList()).filter(x => x && x.isActive !== false && x.name);",
"  const s = list.find(x => x.woreda && normPlace(x.woreda.name) === w) ||",
"            list.find(x => /\\bcbhi\\b/i.test(x.name) && normPlace(String(x.name).replace(/\\bcbhi\\b/ig, ' ')) === w);",
"  return s ? { id: s.id, name: s.name } : null;",
"}",
"/** Fill woreda id, kebele and house number on the Dagu patient from the OpenMRS address (never overwrites a value already set). */",
"async function applyPatientAddress(pt, addr, meta) {",
"  if (!pt || !addr) return;",
"  try {",
"    if (!pt.woredaId) {",
"      pt.woredaId = await resolveWoredaId(addr);",
"      if (!pt.woredaId && meta) meta.woredaUnmatched = [addr.region, addr.zone, addr.woreda || addr.cityVillage].filter(Boolean).join(' / ');",
"    }",
"  } catch (e) { winston.warn('[address] Dagu woreda lookup failed: ' + e.message); }",
"  if (!pt.kebele && !isJunkValue(addr.kebele)) pt.kebele = String(addr.kebele).trim().slice(0, 50);",
"  if (!pt.houseNumber && !isJunkValue(addr.houseNumber)) pt.houseNumber = String(addr.houseNumber).trim().slice(0, 50);",
"}", "", ""])
    s = sub1(s, r"(async function applyDaguKeysAndSponsor\(sendData\) \{)", lambda m: helpers + m.group(1), 'mapping applyDaguKeysAndSponsor')
    # fetch OpenMRS billing + address for every patient (was: credit/free only)
    s = sub1(s, r"(\r?\n)(\s*)if \(parentCode\) \{\r?\n\s*let billing = \{\};\r?\n\s*try \{ billing = \(await emr\.getPatientPaymentType\(pt\.rowGuid\)\) \|\| \{\}; \} catch \(e\) \{ billing = \{\}; \}",
             lambda m: m.group(1) + m.group(2) + "let billing = {};" + e + m.group(2) + "try { billing = (await emr.getPatientPaymentType(pt.rowGuid)) || {}; } catch (e) { billing = {}; }" + e +
                       m.group(2) + "await applyPatientAddress(pt, billing.address, item._meta);" + e + m.group(2) + "if (parentCode) {", 'mapping billing fetch')
    # sponsor: CBHI agreed woreda -> mapped credit company -> default (logged)
    s = sub1(s, r"(\s*)let sponsor = sponsorMapping\.lookup\(billing\.creditCompanyUuid\);\r?\n\s*item\._meta\.creditCompanyUuid = billing\.creditCompanyUuid;\r?\n\s*if \(!sponsor\) sponsor = sponsorMapping\.lookup\('__default__'\);",
             lambda m: (lambda i: i + "item._meta.creditCompanyUuid = billing.creditCompanyUuid;" +
                 i + "const cbhiWoreda = billing.attributes && billing.attributes.CBHIAgreedWoreda;" +
                 i + "let sponsor = null;" +
                 i + "if (/cbhi/i.test(String(billing.creditType || ''))) {" +
                 i + "  sponsor = await resolveCbhiSponsor(cbhiWoreda);" +
                 i + "  if (sponsor) item._meta.sponsorSource = 'CBHI agreed woreda';" +
                 i + "}" +
                 i + "if (!sponsor) { sponsor = sponsorMapping.lookup(billing.creditCompanyUuid); if (sponsor) item._meta.sponsorSource = 'credit company'; }" +
                 i + "if (!sponsor) {" +
                 i + "  sponsor = sponsorMapping.lookup('__default__');" +
                 i + "  if (sponsor) {" +
                 i + "    item._meta.sponsorSource = 'default';" +
                 i + "    winston.warn('[sponsor] card ' + pt.cardNumber + ': no Dagu sponsor from OpenMRS (credit type \"' + (billing.creditType || '') + '\", company \"' + (billing.creditCompany || '') + '\", CBHI woreda \"' + (cbhiWoreda || '') + '\") -> default ' + sponsor.name);" +
                 i + "  }" +
                 i + "}")(m.group(1)), 'mapping sponsor lookup')
    s = s.rstrip('\r\n') + e + "module.exports.resolveWoredaId = resolveWoredaId;" + e + "module.exports.resolveCbhiSponsor = resolveCbhiSponsor;" + e + "module.exports.applyPatientAddress = applyPatientAddress;" + e
    wr(p, s); print('mapping.js patched')
else: print('mapping.js already patched')
