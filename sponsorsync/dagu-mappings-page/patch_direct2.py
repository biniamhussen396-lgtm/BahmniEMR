"""Follow-up: mapped targets outside the facility item list are looked up in the Dagu DB; only confirmed misses count as problems."""
import sys, os
root = sys.argv[1] if len(sys.argv) > 1 else '.'


def patch(rel, pairs):
    p = os.path.join(root, rel)
    raw = open(p, 'rb').read().decode('utf-8')
    crlf = '\r\n' in raw
    s = raw.replace('\r\n', '\n')
    for old, new in pairs:
        if s.count(old) != 1:
            raise SystemExit('expected 1 match in %s, found %d: %r' % (rel, s.count(old), old[:70]))
        s = s.replace(old, new)
    if crlf:
        s = s.replace('\n', '\r\n')
    open(p, 'wb').write(s.encode('utf-8'))
    print('patched', rel)


patch('routes/daguMappings.js', [
    ('''    if (!units.length && gs.length) {
      try {
        const list = await cached('itemNames:' + gs.length, 10 * 60000, () => daguItemUnits('lower(iu.rowguid::text) = any($1::text[])', [gs], 5000))
        names = new Map(list.map(x => [x.rowguid, x]))
      } catch (e) { notes.push('Dagu database not reachable either (' + e.message + '); ids are shown') }
    }''',
     '''    // Mapped targets that are not in this facility's item list: look them up in Dagu's database.
    const notListed = gs.filter(g => !names.has(g))
    let dbChecked = !notListed.length
    if (notListed.length) {
      try {
        const list = await cached('itemNames:' + notListed.join(',').length + ':' + notListed.length, 10 * 60000, () => daguItemUnits('lower(iu.rowguid::text) = any($1::text[])', [notListed], 5000))
        for (const x of list) names.set(x.rowguid, x)
        dbChecked = true
      } catch (e) { notes.push(notListed.length + ' mapped Dagu items are outside this facility\\'s item list and Dagu\\'s database is not reachable now (' + e.message + '), so their names are not shown') }
    }'''),
    ("      return { key: k, emrName: m[k].drugName || '', daguRowguid: m[k].daguRowguid, daguName: x ? x.name : null, daguId: x ? x.id : null, updatedAt: m[k].updatedAt }\n    }).sort((a, b) => a.emrName.localeCompare(b.emrName))\n    // Items linked",
     "      return { key: k, emrName: m[k].drugName || '', daguRowguid: m[k].daguRowguid, daguName: x ? x.name : null, daguId: x ? x.id : null, updatedAt: m[k].updatedAt, unverified: !x && !dbChecked }\n    }).sort((a, b) => a.emrName.localeCompare(b.emrName))\n    // Items linked"),
    ("problems: rows.filter(r => !r.daguName).length +", "problems: rows.filter(r => !r.daguName && !r.unverified).length +"),
])

patch('eapts-ui/views/daguMappings.html', [
    ('<span ng-if="!r.daguName" class="text-danger"><i class="fa fa-exclamation-triangle"></i> not found in Dagu</span>',
     '<span ng-if="!r.daguName && !r.unverified" class="text-danger"><i class="fa fa-exclamation-triangle"></i> not found in Dagu</span>\n                        <span ng-if="!r.daguName && r.unverified" class="text-muted"><i class="fa fa-question-circle"></i> name not available (Dagu database not reachable)</span>'),
])

patch('eapts-ui/controllers/daguMappingsController.js', [
    (": (!r.daguName || r.daguMissing);", ": ((!r.daguName && !r.unverified) || r.daguMissing);"),
    ("return !r.direct && (!r.daguName || r.daguMissing);", "return !r.direct && ((!r.daguName && !r.unverified) || r.daguMissing);"),
])
