"""Dagu Mappings > Drugs & supplies: show items linked directly (same id), read Dagu items from the API.
Run from the emr-eAPTs folder:  python patch_direct.py <emr-eAPTs dir>"""
import sys, os, re

root = sys.argv[1] if len(sys.argv) > 1 else '.'


def patch(rel, pairs):
    p = os.path.join(root, rel)
    raw = open(p, 'rb').read().decode('utf-8')
    crlf = '\r\n' in raw
    s = raw.replace('\r\n', '\n')
    for old, new in pairs:
        if callable(old):
            s2 = old(s)
            if s2 == s:
                raise SystemExit('pattern not applied in ' + rel)
            s = s2
            continue
        if s.count(old) != 1:
            raise SystemExit('expected 1 match in %s, found %d: %r' % (rel, s.count(old), old[:70]))
        s = s.replace(old, new)
    if crlf:
        s = s.replace('\n', '\r\n')
    open(p, 'wb').write(s.encode('utf-8'))
    print('patched', rel)


# ---------------- backend ----------------
API_FUNCS = r"""
// Dagu item units from Dagu's API (works when the database link is down), cached 10 min.
const daguItemUnitsApi = () => cached('iuApi', 10 * 60000, async () =>
  (await daguGet('/api/Patient/ItemUnit')).map(x => ({
    id: x.itemUnitId, rowguid: String(x.itemUnitRowguid || '').toLowerCase(),
    name: (x.itemName || '') + (x.unitName ? ' [' + x.unitName + ']' : '')
  })).filter(x => x.rowguid))
async function searchItemUnits(q, fallback) {
  try {
    const words = normText(q).split(' ').filter(Boolean)
    return (await daguItemUnitsApi()).filter(x => { const n = normText(x.name); return words.every(w => n.includes(w)) }).slice(0, 60)
  } catch (e) { return fallback() }
}
"""

OMRS_DRUGS = r"""
// All OpenMRS drugs: uuid -> { name, retired }. Two passes (all, then active only) because the
// default representation has no "retired" field. Cached 10 min.
async function omrsDrugPages(extra) {
  const out = new Map()
  for (let start = 0; start < 50000; start += 100) {
    const r = await omrs('/drug?v=default&limit=100&startIndex=' + start + extra)
    const list = r.results || []
    for (const d of list) out.set(String(d.uuid).toLowerCase(), d.name || d.display || '')
    if (list.length < 100) break
  }
  return out
}
const omrsDrugs = () => cached('omrsDrugs', 10 * 60000, async () => {
  const all = await omrsDrugPages('&includeAll=true')
  const active = await omrsDrugPages('')
  const out = new Map()
  for (const [g, name] of all) out.set(g, { name, retired: !active.has(g) })
  return out
})
"""

OLD_DRUGS = re.compile(r"  if \(type === 'drugs'\) \{\n    const m = readJson\(F\.items, \{\}\)\n.*?\n    return \{ rows, searchDagu: true, searchOpenmrs: true, note: daguError .*?\n  \}\n", re.S)

NEW_DRUGS = r"""  if (type === 'drugs') {
    const m = readJson(F.items, {})
    const keys = Object.keys(m)
    const notes = []
    let units = []
    try { units = await daguItemUnitsApi() } catch (e) { notes.push('Dagu item list could not be read from the API (' + e.message + ')') }
    let names = new Map(units.map(x => [x.rowguid, x]))
    const gs = [...new Set(keys.map(k => String(m[k].daguRowguid).toLowerCase()))]
    if (!units.length && gs.length) {
      try {
        const list = await cached('itemNames:' + gs.length, 10 * 60000, () => daguItemUnits('lower(iu.rowguid::text) = any($1::text[])', [gs], 5000))
        names = new Map(list.map(x => [x.rowguid, x]))
      } catch (e) { notes.push('Dagu database not reachable either (' + e.message + '); ids are shown') }
    }
    let drugs = null
    try { drugs = await omrsDrugs() } catch (e) { notes.push('OpenMRS drug list could not be read (' + e.message + ')') }
    const rows = keys.map(k => {
      const x = names.get(String(m[k].daguRowguid).toLowerCase())
      return { key: k, emrName: m[k].drugName || '', daguRowguid: m[k].daguRowguid, daguName: x ? x.name : null, daguId: x ? x.id : null, updatedAt: m[k].updatedAt }
    }).sort((a, b) => a.emrName.localeCompare(b.emrName))
    // Items linked directly: the OpenMRS drug uuid is the Dagu item unit rowguid, so no mapping is needed.
    const mappedKeys = new Set(keys.map(k => k.toLowerCase()))
    const direct = units.filter(u => !mappedKeys.has(u.rowguid)).map(u => {
      const d = drugs && drugs.get(u.rowguid)
      return {
        key: u.rowguid, emrName: d ? d.name : '', daguRowguid: u.rowguid, daguName: u.name, daguId: u.id, direct: true,
        omrsStatus: !drugs ? 'unknown' : !d ? 'missing' : d.retired ? 'retired' : 'active'
      }
    }).sort((a, b) => (a.emrName || a.daguName).localeCompare(b.emrName || b.daguName))
    const cnt = (f) => direct.filter(f).length
    const summary = {
      mapped: rows.length, direct: direct.length,
      directActive: cnt(r => r.omrsStatus === 'active'), directRetired: cnt(r => r.omrsStatus === 'retired'), directMissing: cnt(r => r.omrsStatus === 'missing'),
      problems: rows.filter(r => !r.daguName).length + cnt(r => r.omrsStatus === 'retired' || r.omrsStatus === 'missing')
    }
    return { rows: rows.concat(direct), summary, searchDagu: true, searchOpenmrs: true, note: notes.join('; ') || null }
  }
"""


def search_line(s):
    lines = s.split('\n')
    for i, l in enumerate(lines):
        t = "if (type === 'drugs') return daguItemUnits("
        if t in l and 'searchItemUnits' not in l:
            indent = l[:len(l) - len(l.lstrip())]
            call = l.strip()[len("if (type === 'drugs') return "):]
            lines[i] = indent + "if (type === 'drugs') return searchItemUnits(q, () => " + call + ')'
            return '\n'.join(lines)
    return s


patch('routes/daguMappings.js', [
    ("help: 'OpenMRS drug -> Dagu item unit, for drugs whose OpenMRS id is not already a Dagu item unit id.'",
     "help: 'OpenMRS drug -> Dagu item unit. \"Mapped\" rows translate drugs whose OpenMRS id differs from Dagu. \"Linked directly\" rows have the same id in both systems and need no mapping; they are shown with their OpenMRS status.'"),
    ("  return r.rows.map(x => ({ id: x.id, rowguid: x.rowguid, name: x.name + (x.unit ? ' [' + x.unit + ']' : '') }))\n}\n",
     "  return r.rows.map(x => ({ id: x.id, rowguid: x.rowguid, name: x.name + (x.unit ? ' [' + x.unit + ']' : '') }))\n}\n" + API_FUNCS),
    ("// ---------- per-type read ----------\n", OMRS_DRUGS + "\n// ---------- per-type read ----------\n"),
    (lambda s: OLD_DRUGS.sub(lambda _m: NEW_DRUGS, s, count=1), None),
    (search_line, None),
])

# ---------------- page ----------------
patch('eapts-ui/views/daguMappings.html', [
    ('        <input type="text" class="form-control input-sm" style="max-width:320px;" ng-model="filter.text" placeholder="Filter {{active.label | lowercase}}...">\n',
     '''        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
            <input type="text" class="form-control input-sm" style="width:300px;" ng-model="filter.text" ng-change="limit = 300" placeholder="Filter {{active.label | lowercase}}...">
            <div class="btn-group btn-group-xs" ng-if="data.summary">
                <button type="button" class="btn btn-default" ng-class="{active: filter.kind === ''}" ng-click="setKind('')">All ({{data.rows.length}})</button>
                <button type="button" class="btn btn-default" ng-class="{active: filter.kind === 'mapped'}" ng-click="setKind('mapped')">Mapped ({{data.summary.mapped}})</button>
                <button type="button" class="btn btn-default" ng-class="{active: filter.kind === 'direct'}" ng-click="setKind('direct')">Linked directly ({{data.summary.direct}})</button>
                <button type="button" class="btn btn-default" ng-class="{active: filter.kind === 'problem', 'btn-danger': data.summary.problems && filter.kind !== 'problem'}" ng-click="setKind('problem')">Problems ({{data.summary.problems}})</button>
            </div>
        </div>
'''),
    ('<tr ng-repeat="r in rows() track by r.key">', '<tr ng-repeat="r in rows() | limitTo: limit track by r.key">'),
    ('                        <div class="dm-id" ng-if="r.key !== r.emrName && !r.isDefault">{{r.key}}</div>\n',
     '''                        <div class="dm-id" ng-if="r.key !== r.emrName && !r.isDefault">{{r.key}}</div>
                        <span ng-if="r.omrsStatus === 'retired'" class="label label-warning">retired in OpenMRS</span>
                        <span ng-if="r.omrsStatus === 'missing'" class="label label-danger">not in OpenMRS</span>
'''),
    ('                    <td class="dm-arrow"><i class="fa fa-long-arrow-right"></i></td>\n',
     '''                    <td class="dm-arrow">
                        <i class="fa fa-long-arrow-right" ng-if="!r.direct"></i>
                        <span class="label label-info" ng-if="r.direct" title="Same id in OpenMRS and Dagu: sent as is">same id</span>
                    </td>
'''),
    ('<button type="button" class="btn btn-default btn-xs" ng-click="openForm(r)" title="Change">',
     '<span class="text-muted small" ng-if="r.direct" title="Same id in both systems, no mapping needed"><i class="fa fa-link"></i> linked directly</span>\n                        <button type="button" class="btn btn-default btn-xs" ng-if="!r.direct" ng-click="openForm(r)" title="Change">'),
    ('<button type="button" class="btn btn-danger btn-xs" ng-if="!r.isDefault" ng-click="remove(r)" title="Remove">',
     '<button type="button" class="btn btn-danger btn-xs" ng-if="!r.isDefault && !r.direct" ng-click="remove(r)" title="Remove">'),
    ('        </table>\n    </div>\n',
     '''        </table>
        <div class="text-center" style="padding:8px;" ng-if="rows().length > limit">
            <button type="button" class="btn btn-default btn-sm" ng-click="showMore()">Show more ({{rows().length - limit}} not shown)</button>
        </div>
    </div>
'''),
])

patch('eapts-ui/controllers/daguMappingsController.js', [
    ("        $scope.filter = { text: '' };\n",
     "        $scope.filter = { text: '', kind: '' };\n        $scope.limit = 300;\n        $scope.showMore = function () { $scope.limit += 500; };\n        $scope.setKind = function (k) { $scope.filter.kind = k; $scope.limit = 300; };\n"),
    ("            $scope.filter.text = '';\n",
     "            $scope.filter.text = '';\n            $scope.filter.kind = '';\n            $scope.limit = 300;\n"),
    ("        $scope.rows = function () {\n",
     "        function isProblem(r) {\n            return r.direct ? (r.omrsStatus === 'retired' || r.omrsStatus === 'missing') : (!r.daguName || r.daguMissing);\n        }\n        $scope.rows = function () {\n"),
    ('''            if (!q) return $scope.data.rows;
            return $scope.data.rows.filter(function (r) {
                return [r.emrName, r.key, r.daguName, r.daguRowguid, r.daguId].join(' ').toLowerCase().indexOf(q) !== -1;
            });''',
     '''            var kind = $scope.filter.kind;
            if (!q && !kind) return $scope.data.rows;
            return $scope.data.rows.filter(function (r) {
                if (kind === 'mapped' && r.direct) return false;
                if (kind === 'direct' && !r.direct) return false;
                if (kind === 'problem' && !isProblem(r)) return false;
                return !q || [r.emrName, r.key, r.daguName, r.daguRowguid, r.daguId, r.omrsStatus].join(' ').toLowerCase().indexOf(q) !== -1;
            });'''),
    ('filter(function (r) { return !r.daguName || r.daguMissing; })',
     'filter(function (r) { return !r.direct && (!r.daguName || r.daguMissing); })'),
])
