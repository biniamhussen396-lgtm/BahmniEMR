import subprocess

cmd = r"""
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -At -c "SELECT id, feed_uri, retries FROM failed_events ORDER BY id DESC LIMIT 10;"
echo "=== FIND bahmni-saleorder IN ODOO ==="
docker exec bahmni-standard-odoo-1 grep -rn "bahmni-saleorder" /opt /etc /mnt /usr/lib/python3 2>/dev/null | head -n 10
echo "=== CHECK ODOO-CONNECT LOGS FOR saleorder ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -C 4 'bahmni-saleorder' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log 2>/dev/null | head -n 20"
"""
proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
