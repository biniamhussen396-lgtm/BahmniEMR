import subprocess

cmd = r"""
echo "=== 1. CHECK IF 3397 PATIENT EXISTS NOW IN ODOO ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -At -c "SELECT id, name, ref, uuid FROM res_partner WHERE uuid = '439078ad-5d14-49c3-a3fa-41ba8b316450';"
echo "=== 2. CHECK ODOO-CONNECT LOGS FOR SALEORDER FAILED JOB ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "grep -E 'saleOrderFeedFailed|openerpSaleOrderFeedQuartzFailedJob|b3d0b927-7e50-48d0-99c7-3d98c05a5358' /sys:catalina.base_IS_UNDEFINED/logs/openerp-feed-service.log | tail -n 20"
echo "=== 3. CHECK BAHMNI BACKUP SERVICE LOGS FOR OdooSync ==="
journalctl -u bahmni-backup.service -n 25 --no-pager | grep -iE 'OdooSync|OdooWatchdog|partner_id|error'
"""
proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
