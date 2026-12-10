import subprocess, shutil, os

plink = r"C:\Program Files\PuTTY\plink.exe"
if not os.path.isfile(plink):
    plink = shutil.which("plink")

pw = "   "
remote_cmd = """echo '   ' | sudo -S docker exec bahmni-standard-openmrs-1 tail -n 250 /openmrs/data/openmrs.log"""
res = subprocess.run([plink, "-batch", "-ssh", "-pw", pw, "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True, errors='replace')
print("CODE:", res.returncode)
print("STDOUT:\n", res.stdout)
if res.stderr:
    print("STDERR:\n", res.stderr)
