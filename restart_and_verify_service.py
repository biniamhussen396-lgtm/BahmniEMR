import subprocess

cmd = """
python3 -c "
import os, subprocess, time

# Kill existing backup service
subprocess.run(['sudo', '-S', 'pkill', '-9', '-f', 'bahmni_backup_service.py'], input=b'   \\n')
time.sleep(1)

# Start new backup service in background detached
subprocess.Popen(['sudo', '-S', '/usr/bin/python3', '/opt/emr/bahmni-docker/bahmni-standard/bahmni_backup_service.py', '--daemon'], 
                 input=b'   \\n', stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
time.sleep(2)
"
ps -ef | grep bahmni_backup_service
curl -k -s https://localhost/backup-api/api/reports-manager/reports | head -c 300
"""

proc = subprocess.Popen(
    ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", cmd],
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE
)
out, err = proc.communicate()
print("STDOUT:", out.decode(errors="replace"))
print("STDERR:", err.decode(errors="replace"))
