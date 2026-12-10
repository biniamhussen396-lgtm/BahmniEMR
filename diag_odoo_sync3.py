import subprocess

remote_cmd = r"""
echo "=== 1. RECENT LOGS IN ODOO-CONNECT (NON-QUARTZ-NOISE) ==="
docker logs --since 1h bahmni-standard-odoo-connect-1 2>&1 | grep -v "QuartzSchedulerThread" | grep -v "DataSourceTransactionManager" | grep -v "eventsPublisherJob" | tail -n 50
echo "=== 2. CHECK ODOO-CONNECT RUNNING THREADS / CONFIG ==="
docker exec bahmni-standard-odoo-connect-1 env | grep -iE "OPENMRS|ODOO|FEED|QUARTZ|URI|INTERVAL"
echo "=== 3. CHECK ATOMFEED ENCOUNTER/56633 vs ENCOUNTER/4 ==="
docker exec bahmni-standard-openmrsdb-1 mysql -uopenmrs-user -pulDHfskBAYSFkOPBGkkjCPbv openmrs -e "SELECT min(id), max(id), count(*) FROM event_records WHERE category='encounter';"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
