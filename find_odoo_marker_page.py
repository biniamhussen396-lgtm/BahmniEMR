import subprocess

remote_py = r"""
import subprocess, re

# 1. Check last sale_order in Odoo
out_so = subprocess.check_output([
    "docker", "exec", "bahmni-standard-odoodb-1",
    "psql", "-U", "odoo", "-d", "odoo", "-At", "-F", "\t",
    "-c", "SELECT id, name, origin, create_date FROM sale_order ORDER BY id DESC LIMIT 3;"
], text=True)
print("Last Odoo sale_orders:\n" + out_so)

# 2. Find OpenMRS event_records around 2026-11-23 19:20:01
out_er = subprocess.check_output([
    "docker", "exec", "bahmni-standard-openmrsdb-1",
    "mysql", "--default-character-set=utf8mb4", "-uopenmrs-user", "-pulDHfskBAYSFkOPBGkkjCPbv", "openmrs", "-N", "-B",
    "-e", "SELECT id, uuid, title, date_created FROM event_records WHERE category='encounter' AND date_created >= '2026-11-23 19:15:00' ORDER BY id ASC LIMIT 10;"
]).decode("utf-8", errors="replace")
print("OpenMRS event_records around 2026-11-23 19:15-19:20:\n" + out_er)

# 3. Check OpenELIS current encounter page (56633) vs 55000-56633 to locate the exact page for 2026-11-23 19:20
# Binary search between page 55000 and 56635 via curl inside odoo-connect
lo, hi = 55000, 56635
target_date = "2026-11-23T19:18"
best_page = None
best_xml = ""

while lo <= hi:
    mid = (lo + hi) // 2
    xml = subprocess.check_output([
        "docker", "exec", "bahmni-standard-odoo-connect-1",
        "curl", "-s", f"http://openmrs:8080/openmrs/ws/atomfeed/encounter/{mid}"
    ], text=True)
    dates = re.findall(r"<updated>([^<]+)</updated>", xml)
    # first date is feed updated, subsequent are entry updated
    entry_dates = dates[1:] if len(dates) > 1 else dates
    if not entry_dates:
        hi = mid - 1
        continue
    min_d, max_d = min(entry_dates), max(entry_dates)
    if max_d < target_date:
        lo = mid + 1
    elif min_d > target_date:
        hi = mid - 1
    else:
        best_page = mid
        best_xml = xml
        break

if best_page is None:
    best_page = lo
    best_xml = subprocess.check_output([
        "docker", "exec", "bahmni-standard-odoo-connect-1",
        "curl", "-s", f"http://openmrs:8080/openmrs/ws/atomfeed/encounter/{best_page}"
    ], text=True)

print(f"Found AtomFeed page: encounter/{best_page}")
entries = re.findall(r"<entry>.*?<id>([^<]+)</id>.*?<updated>([^<]+)</updated>.*?</entry>", best_xml, re.S)
for eid, upd in entries:
    print(f"  entry: {eid} | updated: {upd}")
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", f"python3 -c {subprocess.list2cmdline([remote_py])}"]
proc = subprocess.run(cmd, capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
