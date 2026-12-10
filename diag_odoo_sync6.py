import subprocess

remote_cmd = r"""
echo "=== 1. CHECK LOG FILES IN ODOO-CONNECT ==="
docker exec bahmni-standard-odoo-connect-1 find / -name "*openerp-feed-service*" 2>/dev/null
echo "=== 2. CHECK TAIL OF TOMCAT/CATALINA LOGS IN ODOO-CONNECT ==="
docker exec bahmni-standard-odoo-connect-1 sh -c "ls -la /usr/local/tomcat/logs/ /sys:catalina.base_IS_UNDEFINED/logs/ 2>/dev/null; tail -n 60 /usr/local/tomcat/logs/catalina* 2>/dev/null || true"
echo "=== 3. CHECK jobs-context.xml ==="
docker exec bahmni-standard-odoo-connect-1 cat /run/bahmni-erp-connect/bahmni-erp-connect/WEB-INF/classes/jobs-context.xml | head -n 90
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
