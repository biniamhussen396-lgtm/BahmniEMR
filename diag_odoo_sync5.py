import subprocess

remote_cmd = r"""
echo "=== 1. ODOO-CONNECT LOGS SINCE 40h (NON-NOISE) ==="
docker logs --since 40h bahmni-standard-odoo-connect-1 2>&1 | grep -v "QuartzSchedulerThread" | grep -v "DataSourceTransactionManager" | grep -v "eventsPublisherJob" | tail -n 80
echo "=== 2. CHECK update_openmrs_host_port.sh ==="
docker exec bahmni-standard-odoo-connect-1 cat /run/bahmni-erp-connect/update_openmrs_host_port.sh 2>/dev/null || docker exec bahmni-standard-odoo-connect-1 find / -name "update_openmrs_host_port.sh" 2>/dev/null
echo "=== 3. CHECK OPENMRS ENCOUNTER/4 ==="
docker exec bahmni-standard-odoo-connect-1 curl -s -i "http://openmrs:8080/openmrs/ws/atomfeed/encounter/4" 2>/dev/null | head -n 30 || true
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
