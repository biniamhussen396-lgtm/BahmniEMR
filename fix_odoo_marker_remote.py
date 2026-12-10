import subprocess, time

sql = """
UPDATE markers
SET feed_uri_for_last_read_entry = 'http://openmrs:8080/openmrs/ws/atomfeed/encounter/55882',
    last_read_entry_id = 'tag:atomfeed.ict4h.org:f50dce9c-5d41-412e-bf9c-a806f54ee4c3'
WHERE feed_uri = 'http://openmrs:8080/openmrs/ws/atomfeed/encounter/recent';
SELECT * FROM markers WHERE feed_uri = 'http://openmrs:8080/openmrs/ws/atomfeed/encounter/recent';
"""

proc = subprocess.run(
    ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", "docker exec -i bahmni-standard-odoodb-1 psql -U odoo -d odoo"],
    input=sql, capture_output=True, text=True
)
print("Update marker:", proc.returncode)
print(proc.stdout)
print(proc.stderr)

print("Waiting 35 seconds for odoo-connect to process...")
time.sleep(35)

check_sql = """
SELECT * FROM markers WHERE feed_uri = 'http://openmrs:8080/openmrs/ws/atomfeed/encounter/recent';
SELECT id, name, state, create_date FROM sale_order ORDER BY id DESC LIMIT 10;
"""
proc2 = subprocess.run(
    ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", "docker exec -i bahmni-standard-odoodb-1 psql -U odoo -d odoo"],
    input=check_sql, capture_output=True, text=True
)
print("After 35s:")
print(proc2.stdout)
print(proc2.stderr)
