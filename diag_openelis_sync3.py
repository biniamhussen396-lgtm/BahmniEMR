import subprocess

remote_cmd = r"""
echo "=== TESTS WITHOUT SAMPLETYPE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT count(*) AS tests_without_sampletype
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE t.is_active = 'Y' AND stt.id IS NULL;
"
echo "=== LIST OF TESTS WITHOUT SAMPLETYPE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT t.id, t.name, ts.description AS section
FROM test t
LEFT JOIN test_section ts ON t.test_section_id = ts.id
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE t.is_active = 'Y' AND stt.id IS NULL
ORDER BY t.id DESC LIMIT 40;
"
echo "=== PANELS WITHOUT ITEMS ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT p.id, p.name
FROM panel p
LEFT JOIN panel_item pi ON p.id = pi.panel_id
WHERE pi.id IS NULL
ORDER BY p.id DESC LIMIT 30;
"
echo "=== TYPE_OF_SAMPLE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT id, description, local_abbrev FROM type_of_sample ORDER BY id;
"
echo "=== RECENT FAILED EVENTS ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT id, title, left(error_message, 250) AS err, failed_at, retries
FROM failed_events
ORDER BY id DESC LIMIT 10;
"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
