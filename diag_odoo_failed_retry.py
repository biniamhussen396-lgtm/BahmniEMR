import subprocess

remote_cmd = r"""
echo "=== 1. FULL ERROR MESSAGE OF FAILED EVENT 3397 ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -At -c "SELECT error_message FROM failed_events WHERE id = 3397;"
echo "=== 2. ODOO-CONNECT FAILED JOB & MAX RETRIES CONFIG ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -rn 'retry\|maxFailed\|FailedJob\|saleorder' /run/bahmni-erp-connect/bahmni-erp-connect/WEB-INF/classes/ 2>/dev/null | head -n 30"
echo "=== 3. ODOO-1 LOGS FOR bahmni-saleorder ==="
docker logs --tail 60 bahmni-standard-odoo-1 2>&1 | grep -iE "bahmni-saleorder|error|traceback|exception" | tail -n 30
echo "=== 4. CHECK ODOO-CONNECT FAILED EVENTS LOGS ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -iE 'processFailedEvents|FailedEvent|3397' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log 2>/dev/null | tail -n 20"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
