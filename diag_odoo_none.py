import subprocess

cmd = r"""
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "\d failed_events"
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -At -c "SELECT id, event_content, retries FROM failed_events WHERE error_message LIKE '%NoneType%' LIMIT 3;"
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -At -c "SELECT id, event_content, retries FROM failed_events WHERE id IN (3397, 3396, 3395);"
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "SELECT count(*), min(failed_at), max(failed_at) FROM failed_event_retry_log;"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
