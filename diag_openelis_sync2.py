import subprocess

remote_cmd = r"""
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT t.id, t.name, t.is_active, stt.sample_type_id, tos.description AS sample_type
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
LEFT JOIN type_of_sample tos ON stt.sample_type_id = tos.id
WHERE t.id IN (1539, 1505, 1621) OR t.name ILIKE '%Leishmania%' OR t.name ILIKE '%SSS%' OR t.name ILIKE '%CD4%';
"
echo "=== PANEL 92 & 257 ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT p.id AS panel_id, p.name AS panel_name, pi.test_id, t.name AS test_name, stt.sample_type_id, tos.description AS sample_type
FROM panel p
LEFT JOIN panel_item pi ON p.id = pi.panel_id
LEFT JOIN test t ON pi.test_id = t.id
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
LEFT JOIN type_of_sample tos ON stt.sample_type_id = tos.id
WHERE p.id IN (92, 257);
"
echo "=== JAVAP REST OF groupOrdersBySampleType ==="
docker exec bahmni-standard-openelis-1 javap -c -p -l /run/bahmni-lab/bahmni-lab/WEB-INF/classes/org/bahmni/feed/openelis/feed/event/GroupBySampleTypeFeedProcessor.class | grep -A 100 "groupOrdersBySampleType" | tail -n 60
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
