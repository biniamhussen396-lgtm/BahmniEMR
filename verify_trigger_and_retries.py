import subprocess

sql_check = r"""
-- Verify trigger works on new test insert (inside a rolled-back transaction)
BEGIN;
INSERT INTO test (id, name, description, is_active, is_reportable)
VALUES (999999, 'TEMP_TRIGGER_CHECK_TEST', 'TEMP', 'Y', 'Y');
SELECT t.id, t.name, stt.sample_type_id
FROM test t
JOIN sampletype_test stt ON t.id = stt.test_id
WHERE t.id = 999999;
ROLLBACK;

-- Check remaining retries=0 failed_events from last 7 days
SELECT count(*) AS still_pending_retry
FROM failed_events
WHERE failed_at > NOW() - INTERVAL '7 days'
  AND retries < 10
  AND error_message LIKE '%GroupBySampleTypeFeedProcessor%';
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", "docker exec -i bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims"]
proc = subprocess.run(cmd, input=sql_check, capture_output=True, text=True)
print("Return code:", proc.returncode)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
