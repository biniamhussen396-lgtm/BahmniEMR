import subprocess
from run_remote_cmd import run_remote

def fetch_file(container_path, local_path):
    rc, out, err = run_remote(f"docker exec bahmni-standard-appointments-1 cat {container_path}")
    if rc == 0:
        # out has RC: 0\nOUT:\n ...
        # But wait, run_remote returns (rc, stdout, stderr)
        with open(local_path, 'w', encoding='utf-8') as f:
            f.write(out)
        print(f"Fetched {container_path} -> {local_path} ({len(out)} bytes)")
    else:
        print(f"Failed to fetch {container_path}: {err}")

fetch_file("/usr/local/apache2/htdocs/appointments/speciality-admin.html", "apps/ui/app/appointments/speciality-admin.html")
fetch_file("/usr/local/apache2/htdocs/appointments/provider-admin.html", "apps/ui/app/appointments/provider-admin.html")
