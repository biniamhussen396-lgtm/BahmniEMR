import subprocess

remote_cmd = r"""
echo "=== 1. ODOO-CONNECT STARTUP LOGS (HEAD 100) ==="
docker logs bahmni-standard-odoo-connect-1 2>&1 | grep -v "QuartzSchedulerThread" | grep -v "DataSourceTransactionManager" | head -n 80
echo "=== 2. CHECK ODOODB QUARTZ TABLES ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "\dt qrtz*"
echo "=== 3. CHECK ODOO-CONNECT RESTART ==="
docker exec bahmni-standard-odoo-connect-1 ps aux
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
