import subprocess

cmd = r"""
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -iE 'FailedJob|processFailedEvents|openerpSaleOrderFeedQuartzFailedJob|Failed to process failed event' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log | tail -n 20"
echo "--- OLDEST FAILED EVENTS ---"
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "SELECT id, title, failed_at, retries, left(error_message, 120) FROM failed_events ORDER BY id ASC LIMIT 10;"
"""
proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
