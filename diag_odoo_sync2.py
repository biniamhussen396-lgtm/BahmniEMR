import subprocess

remote_cmd = r"""
echo "=== 1. ODOO-CONNECT ERRORS/WARNINGS IN LOGS ==="
docker logs bahmni-standard-odoo-connect-1 2>&1 | grep -iE "ERROR|WARN|Exception|encounter|Quartz|Scheduler" | tail -n 50
echo "=== 2. OPENELIS MARKERS (FOR COMPARISON) ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT * FROM markers;"
echo "=== 3. OPENMRS EVENT_RECORDS LATEST ENCOUNTER ==="
docker exec bahmni-standard-openmrsdb-1 mysql -uopenmrs-user -pulDHfskBAYSFkOPBGkkjCPbv openmrs -e "SELECT id, uuid, title, category, date_created FROM event_records WHERE category = 'encounter' ORDER BY id DESC LIMIT 5;"
echo "=== 4. OPENMRS EVENT_RECORDS FOR c44050fb-23ed-44f1-a1bc-0e5cf2d655e4 ==="
docker exec bahmni-standard-openmrsdb-1 mysql -uopenmrs-user -pulDHfskBAYSFkOPBGkkjCPbv openmrs -e "SELECT id, uuid, title, category, date_created FROM event_records WHERE uuid LIKE '%c44050fb-23ed-44f1-a1bc-0e5cf2d655e4%';"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
