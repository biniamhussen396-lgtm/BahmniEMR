import subprocess

remote_py = r"""
import subprocess, json

# 1. Get all external_reference from OpenELIS
out_er = subprocess.check_output([
    "docker", "exec", "bahmni-standard-openelisdb-1",
    "psql", "-U", "clinlims", "-d", "clinlims", "-At", "-F", "\t",
    "-c", "SELECT external_id, type, item_id FROM external_reference WHERE type IN ('Test', 'Panel');"
], text=True)

er_tests = set()
er_panels = set()
for line in out_er.strip().splitlines():
    parts = line.split("\t")
    if len(parts) >= 3:
        ext_id, typ, item_id = parts[0], parts[1], parts[2]
        if typ == "Test":
            er_tests.add(ext_id)
        elif typ == "Panel":
            er_panels.add(ext_id)

print(f"OpenELIS external_reference: {len(er_tests)} Tests, {len(er_panels)} Panels")

# 2. Get all ordered Lab Order concepts in OpenMRS (last 180 days or ever) that are NOT in external_reference
sql_ordered = '''
SELECT DISTINCT c.uuid, cn.name, cc.name AS class_name, COUNT(o.order_id) AS order_cnt
FROM orders o
JOIN order_type ot ON o.order_type_id = ot.order_type_id AND ot.name = 'Lab Order'
JOIN concept c ON o.concept_id = c.concept_id
JOIN concept_class cc ON c.class_id = cc.concept_class_id
LEFT JOIN concept_name cn ON c.concept_id = cn.concept_id AND cn.voided = 0 AND cn.concept_name_type = 'FULLY_SPECIFIED'
WHERE o.voided = 0
GROUP BY c.uuid, cn.name, cc.name
ORDER BY order_cnt DESC;
'''
out_ord = subprocess.check_output([
    "docker", "exec", "bahmni-standard-openmrsdb-1",
    "mysql", "--default-character-set=utf8mb4", "-uopenmrs-user", "-pulDHfskBAYSFkOPBGkkjCPbv", "openmrs", "-N", "-B", "-e", sql_ordered
]).decode("utf-8", errors="replace")

missing_ordered = []
for line in out_ord.strip().splitlines():
    parts = line.split("\t")
    if len(parts) >= 4:
        uuid, name, cls, cnt = parts[0], parts[1], parts[2], int(parts[3])
        if cls == "LabSet" and uuid not in er_panels:
            missing_ordered.append((uuid, name, cls, cnt))
        elif cls != "LabSet" and uuid not in er_tests and uuid not in er_panels:
            missing_ordered.append((uuid, name, cls, cnt))

print(f"Ordered Lab concepts missing from OpenELIS external_reference: {len(missing_ordered)}")
for m in missing_ordered[:30]:
    print("  MISSING ORDERED:", m)

# 3. Check all concepts under 'All Tests and Panels' or 'Lab Samples' in OpenMRS
sql_all_tests = '''
WITH RECURSIVE tree AS (
  SELECT c.concept_id
  FROM concept c
  JOIN concept_name cn ON c.concept_id = cn.concept_id AND cn.voided = 0
  WHERE cn.name IN ('All_Tests_and_Panels', 'All Tests and Panels', 'Lab Samples')
  UNION
  SELECT cs.concept_id
  FROM concept_set cs
  JOIN tree t ON cs.concept_set = t.concept_id
)
SELECT DISTINCT c.uuid, cn.name, cc.name AS class_name
FROM tree t
JOIN concept c ON t.concept_id = c.concept_id AND c.retired = 0
JOIN concept_class cc ON c.class_id = cc.concept_class_id
LEFT JOIN concept_name cn ON c.concept_id = cn.concept_id AND cn.voided = 0 AND cn.concept_name_type = 'FULLY_SPECIFIED'
WHERE cc.name IN ('Test', 'LabSet');
'''
out_tree = subprocess.check_output([
    "docker", "exec", "bahmni-standard-openmrsdb-1",
    "mysql", "--default-character-set=utf8mb4", "-uopenmrs-user", "-pulDHfskBAYSFkOPBGkkjCPbv", "openmrs", "-N", "-B", "-e", sql_all_tests
]).decode("utf-8", errors="replace")

missing_tree = []
total_tree = 0
for line in out_tree.strip().splitlines():
    total_tree += 1
    parts = line.split("\t")
    if len(parts) >= 3:
        uuid, name, cls = parts[0], parts[1], parts[2]
        if cls == "LabSet" and uuid not in er_panels:
            missing_tree.append((uuid, name, cls))
        elif cls == "Test" and uuid not in er_tests:
            missing_tree.append((uuid, name, cls))

print(f"Total Test/LabSet in OpenMRS Lab tree: {total_tree}, missing from OpenELIS external_reference: {len(missing_tree)}")
for m in missing_tree[:40]:
    print("  MISSING IN TREE:", m)

# 4. Check members of empty panels 99, 176, 217 in OpenMRS
sql_panels = '''
SELECT p_cn.name AS panel_name, m.uuid AS member_uuid, m_cn.name AS member_name, m_cc.name AS member_class
FROM concept p
JOIN concept_name p_cn ON p.concept_id = p_cn.concept_id AND p_cn.voided = 0 AND p_cn.concept_name_type = 'FULLY_SPECIFIED'
JOIN concept_set cs ON p.concept_id = cs.concept_set
JOIN concept m ON cs.concept_id = m.concept_id
JOIN concept_class m_cc ON m.class_id = m_cc.concept_class_id
JOIN concept_name m_cn ON m.concept_id = m_cn.concept_id AND m_cn.voided = 0 AND m_cn.concept_name_type = 'FULLY_SPECIFIED'
WHERE p.uuid IN ('166374AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '1026AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', '161468AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
'''
out_p = subprocess.check_output([
    "docker", "exec", "bahmni-standard-openmrsdb-1",
    "mysql", "--default-character-set=utf8mb4", "-uopenmrs-user", "-pulDHfskBAYSFkOPBGkkjCPbv", "openmrs", "-N", "-B", "-e", sql_panels
]).decode("utf-8", errors="replace")
print("Empty OpenELIS panels members in OpenMRS:")
print(out_p or "  (none)")
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", f"python3 -c {subprocess.list2cmdline([remote_py])}"]
proc = subprocess.run(cmd, capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
