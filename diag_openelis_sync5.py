import subprocess

remote_cmd = r"""
echo "=== ORDERED TESTS (IN EXTERNAL_REFERENCE) WITHOUT SAMPLETYPE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT t.id, t.name, ts.description AS section, er.external_id AS openmrs_uuid
FROM test t
JOIN external_reference er ON er.item_id = t.id AND er.type = 'Test'
LEFT JOIN test_section ts ON t.test_section_id = ts.id
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE t.is_active = 'Y' AND stt.id IS NULL
ORDER BY t.id;
"
echo "=== FAILED EVENTS BREAKDOWN ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "
SELECT
  CASE
    WHEN error_message LIKE '%GroupBySampleTypeFeedProcessor%' THEN 'GroupBySampleTypeFeedProcessor NPE'
    WHEN error_message LIKE '%NullPointerException%' THEN 'Other NullPointerException'
    ELSE substring(error_message from 'Caused by: [^\n]+')
  END AS reason,
  count(*)
FROM failed_events
GROUP BY 1
ORDER BY 2 DESC;
"
echo "=== SAMPLETYPE_TEST SEQUENCE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT sequencename, last_value FROM pg_sequences WHERE sequencename LIKE '%sampletype%';"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
