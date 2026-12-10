import subprocess

sql_fix2 = r"""
-- 1. Link Semen analysis test (panel_id = 217) to its member tests in external_reference
INSERT INTO panel_item (id, panel_id, sort_order, test_local_abbrev, lastupdated, test_name, test_id)
SELECT
  nextval('panel_item_seq'),
  217,
  ROW_NUMBER() OVER (ORDER BY t.id),
  LEFT(t.name, 100),
  NOW(),
  LEFT(t.name, 20),
  t.id
FROM external_reference er
JOIN test t ON er.item_id = t.id AND er.type = 'Test'
WHERE er.external_id IN (
  '163663AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '163662AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '163661AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '163660AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '163659AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '163658AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '163657AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  '161467AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
)
AND NOT EXISTS (SELECT 1 FROM panel_item WHERE panel_id = 217 AND test_id = t.id);

-- 2. Backfill the 15 inactive tests without sampletype_test as well (prevents NPE on historical orders)
INSERT INTO sampletype_test (id, sample_type_id, test_id, is_panel)
SELECT nextval('sample_type_test_seq'), 202, t.id, false
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE stt.id IS NULL;

-- 3. Check panel_item for 217, 99, 176
SELECT p.id, p.name, count(pi.id) AS items
FROM panel p
LEFT JOIN panel_item pi ON p.id = pi.panel_id
WHERE p.id IN (99, 176, 217)
GROUP BY p.id, p.name;

-- 4. Check any tests at all without sampletype_test
SELECT count(*) AS total_tests_without_sampletype
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE stt.id IS NULL;

-- 5. Check recent failed_events from last 7 days
SELECT count(*) AS recent_failed_7d
FROM failed_events
WHERE failed_at > NOW() - INTERVAL '7 days';

-- 6. Reset retries for recent (last 7 days) GroupBySampleTypeFeedProcessor failed_events
UPDATE failed_events
SET retries = 0
WHERE failed_at > NOW() - INTERVAL '7 days'
  AND error_message LIKE '%GroupBySampleTypeFeedProcessor%';
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", "docker exec -i bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims"]
proc = subprocess.run(cmd, input=sql_fix2, capture_output=True, text=True)
print("Return code:", proc.returncode)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
