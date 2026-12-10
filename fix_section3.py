import re

path = r'C:\Users\COMPUTER\Documents\emr\openelis-jsp\dashboard\sendToBilling.jsp'
src = open(path, 'rb').read().decode('utf-8', 'replace')
nl = '\r\n' if '\r\n' in src else '\n'
# work on \n-split lines; \r stays at line ends and is preserved on untouched lines
lines = src.replace('\r\n', '\n').split('\n')

# ---- locate anchors (on original list) ----
qa = next(i for i, l in enumerate(lines) if 'org.hibernate.Query qAvail' in l)
sj = next(i for i, l in enumerate(lines) if i > qa and '// Find sample UUID' in l)

start = None
for i, l in enumerate(lines):
    if 'if (!availableNames.isEmpty() && !patientId.isEmpty()) {' in l:
        start = i - 1
        assert '// 1. Trigger Odoo add.available.lab.tests' in lines[start], lines[start]
        break
assert start is not None, 'orphan if not found'
end = None
for j in range(start, len(lines)):
    if 'pyCmd.append(" }])\\n");' in lines[j]:
        end = j
        break
assert end is not None, 'orphan end not found'
k = end + 1
while k < len(lines) and lines[k].strip() == '':
    k += 1

ci = next(i for i, l in enumerate(lines) if 'boolean confirmNow' in l)

print(f'qSo insert before line {sj+1}; orphan delete lines {start+1}..{k}; decls after line {ci+1}')

# ---- apply bottom-up ----
# 1) delete orphan block (comment .. pyCmd final append + trailing blank(s))
del lines[start:k]

# 2) insert stockout query before the sample-UUID comment (after qAvail block)
qso = [
    "        // Find stock-out test names for this sample to void in OpenMRS",
    "        org.hibernate.Query qSo = hSession.createSQLQuery(\"SELECT DISTINCT CAST(test_name AS varchar), CAST(COALESCE(concept_uuid, '') AS varchar) FROM stock_out_selection WHERE (sample_id = :csid OR sample_id = :sid) AND status = 'stockout'\")",
    "            .setParameter(\"csid\", csid).setParameter(\"sid\", sid);",
    "        List soList = qSo.list();",
    "        if (soList != null) {",
    "            for (Object obj : soList) {",
    "                if (obj instanceof Object[]) {",
    "                    Object[] r = (Object[]) obj;",
    "                    if (r[0] != null) stockOutNames.add(r[0].toString().trim());",
    "                }",
    "            }",
    "        }",
    "",
]
# recompute sj after deletion (it was ABOVE the deletion, so unchanged) -> indices before start are unaffected
lines[sj:sj] = qso

# 3) insert declarations right after the confirmNow line
decls = [
    "",
    "    Session hSession = null;",
    "    Transaction tx = null;",
    "    List<String> availableNames = new ArrayList<String>();",
    "    List<String> availableUuids = new ArrayList<String>();",
    "    List<String> stockOutNames = new ArrayList<String>();",
]
lines[ci + 1:ci + 1] = decls

out = nl.join(lines)
open(path, 'wb').write(out.encode('utf-8'))
print('written')

# ---- verify ----
src2 = open(path, 'rb').read().decode('utf-8', 'replace')
depth = 0
for l in src2.split('\n'):
    depth += l.count('{') - l.count('}')
print('brace depth (should be 0):', depth)
