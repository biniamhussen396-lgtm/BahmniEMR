import subprocess

remote_cmd = r"""
echo "=== 1. OPENELIS INACTIVE TESTS OR MISSING SAMPLETYPE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT t.is_active, count(*)
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE stt.id IS NULL
GROUP BY t.is_active;
"

echo "=== 2. OPENELIS PANELS WITHOUT PANEL_ITEM OR SAMPLETYPE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT p.id, p.name, er.external_id AS openmrs_uuid,
       count(pi.id) AS item_count,
       count(stt.id) AS sampletype_count
FROM panel p
LEFT JOIN external_reference er ON er.item_id = p.id AND er.type = 'Panel'
LEFT JOIN panel_item pi ON p.id = pi.panel_id
LEFT JOIN sampletype_test stt ON pi.test_id = stt.test_id
GROUP BY p.id, p.name, er.external_id
HAVING count(pi.id) = 0 OR count(stt.id) = 0
ORDER BY p.id;
"

echo "=== 3. OPENMRS DB ENV ==="
grep -E 'MYSQL|OPENMRS_DB' /opt/emr/bahmni-docker/bahmni-standard/.env 2>/dev/null || true
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
