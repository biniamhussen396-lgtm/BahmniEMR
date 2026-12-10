import subprocess

remote_cmd = r"""
echo "=== 1. CONTAINER STATUS ==="
docker ps -a --filter "name=odoo" --format "{{.Names}}\t{{.Status}}\t{{.RunningFor}}"
echo "=== 2. ODOO-CONNECT LOGS (TAIL 80) ==="
docker logs --tail 80 bahmni-standard-odoo-connect-1 2>&1
echo "=== 3. ODOODB FAILED_EVENTS ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "SELECT id, title, failed_at, retries, left(error_message, 250) AS err FROM failed_events ORDER BY id DESC LIMIT 15;"
echo "=== 4. ODOODB MARKERS ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "SELECT * FROM markers;"
echo "=== 5. RECENT SALE ORDERS IN ODOO ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "SELECT id, name, state, date_order, create_date FROM sale_order ORDER BY id DESC LIMIT 10;"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
