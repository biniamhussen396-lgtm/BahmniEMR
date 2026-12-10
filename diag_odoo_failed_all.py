import subprocess

remote_cmd = r"""
echo "=== 1. CHECK erp-atomfeed.properties ==="
docker exec bahmni-standard-odoo-connect-1 cat /run/bahmni-erp-connect/bahmni-erp-connect/WEB-INF/classes/erp-atomfeed.properties
echo "=== 2. CHECK ALL 39 FAILED EVENTS REASONS IN ODOODB ==="
docker exec bahmni-standard-odoodb-1 psql -U odoo -d odoo -c "
SELECT substring(error_message from 'Error message: [^\n]+') AS msg, count(*)
FROM failed_events
GROUP BY 1
ORDER BY 2 DESC;
"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
