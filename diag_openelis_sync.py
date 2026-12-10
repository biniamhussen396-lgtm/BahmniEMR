import subprocess

remote_cmd = r"""
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT t.id, t.name, t.is_active, tos.id AS sample_type_id, tos.description AS sample_type
FROM test t
LEFT JOIN type_of_sample_test tost ON t.id = tost.test_id
LEFT JOIN type_of_sample tos ON tost.type_of_sample_id = tos.id
WHERE t.name ILIKE '%Leishmania%' OR t.name ILIKE '%SSS%' OR t.name ILIKE '%CD4%';
"
echo "=== PANEL ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT p.id, p.name, tos.id AS sample_type_id, tos.description AS sample_type
FROM panel p
LEFT JOIN type_of_sample_panel tosp ON p.id = tosp.panel_id
LEFT JOIN type_of_sample tos ON tosp.type_of_sample_id = tos.id
WHERE p.name ILIKE '%CD4%' OR p.name ILIKE '%SSS%' OR p.name ILIKE '%Leishmania%';
"
echo "=== EXTERNAL_REFERENCE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT * FROM external_reference
WHERE external_id IN ('60ad565b-bee2-4254-9267-425f8e6e96de', '657AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')
   OR item_id IN (SELECT id FROM test WHERE name ILIKE '%Leishmania%' OR name ILIKE '%SSS%' OR name ILIKE '%CD4%')
   OR item_id IN (SELECT id FROM panel WHERE name ILIKE '%CD4%');
"
echo "=== FAILED EVENTS COUNT ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT count(*), min(failed_at), max(failed_at) FROM failed_events;"
echo "=== JAVAP GroupBySampleTypeFeedProcessor ==="
docker exec bahmni-standard-openelis-1 javap -c -p -l /run/bahmni-lab/bahmni-lab/WEB-INF/classes/org/bahmni/feed/openelis/feed/event/GroupBySampleTypeFeedProcessor.class | grep -A 60 "groupOrdersBySampleType"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
