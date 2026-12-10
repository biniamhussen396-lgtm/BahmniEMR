import subprocess

cmd = r"""
echo "=== 1. FAILED EVENTS 2413 & 2398 ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -At -c "SELECT id, title, event_content, retries, left(error_message, 400) FROM failed_events WHERE id IN (2413, 2398);"
echo "=== 2. CHECK OPENELIS FAILED_EVENTS LAST 7 DAYS ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT id, title, failed_at, retries, left(error_message, 150) FROM failed_events WHERE failed_at > NOW() - INTERVAL '7 days' ORDER BY id DESC;"
echo "=== 3. CHECK OPENELIS LOGS FOR 2413 / FailedEventsJob ==="
docker logs --tail 60 bahmni-standard-openelis-1 2>&1 | grep -iE "2413|getSampleByUuid|OpenELISFeedFailedEventsJob|failed event" | tail -n 20
"""
proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
