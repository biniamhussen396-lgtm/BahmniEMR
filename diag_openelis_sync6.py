import subprocess

remote_cmd = r"""
echo "=== SAMPLETYPE_TEST SAMPLE & MAX ID ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT max(id) FROM sampletype_test; SELECT * FROM sampletype_test ORDER BY id DESC LIMIT 5;"
echo "=== SEQUENCES ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT relname FROM pg_class WHERE relkind = 'S' AND relname ILIKE '%sample%';"
echo "=== PANEL_ITEM COLUMNS ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "\d panel_item"
echo "=== RECENT 10 FAILED EVENTS ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT id, title, failed_at, retries, substring(error_message from 'encounter/[0-9]+') AS enc FROM failed_events ORDER BY id DESC LIMIT 15;"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
