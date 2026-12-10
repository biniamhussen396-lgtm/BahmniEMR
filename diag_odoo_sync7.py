import subprocess

remote_cmd = r"""
echo "=== 1. TAIL OF openerp-feed-service.log ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "ls -lt /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service* | head -n 5"
docker exec bahmni-standard-odoo-connect-1 sh -c "tail -n 100 /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log 2>/dev/null || true"
echo "=== 2. GREP ERRORS IN TODAYS LOGS ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -iE 'ERROR|Exception|saleorder|encounter|marker' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service-11-25-2026-*.log 2>/dev/null | tail -n 50"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
