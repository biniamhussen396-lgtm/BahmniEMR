import subprocess

remote_cmd = r"""
echo "=== EXACT EXCEPTION AROUND OpenERPSaleOrderFeedJob ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -B 12 -A 5 'OpenERPSaleOrderFeedJob.processFeed' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service-11-25-2026-13.log | head -n 25"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
