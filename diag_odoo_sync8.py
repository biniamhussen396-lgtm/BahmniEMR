import subprocess

remote_cmd = r"""
echo "=== 1. CHECK ENCOUNTER MARKER IN LOGS TODAY ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -E 'atomfeed/encounter|SaleOrder|openerpSaleOrderFeed' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service-11-25-2026-13.log 2>/dev/null | tail -n 30"
echo "=== 2. CHECK MARKERS AGAIN ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "SELECT * FROM markers;"
echo "=== 3. CHECK JOBS-CONTEXT TRIGGERS FOR SALE ORDER ==="
docker exec bahmni-standard-odoo-connect-1 grep -A 15 -E "openerpSaleOrderFeed|SaleOrder" /run/bahmni-erp-connect/bahmni-erp-connect/WEB-INF/classes/jobs-context.xml
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
