import re, hashlib, os, subprocess

repo = r'C:\Users\COMPUTER\Documents\emr'
compose = os.path.join(repo, 'bahmni-docker', 'bahmni-standard', 'docker-compose.yml')

mounts = []
with open(compose, encoding='utf-8', errors='replace') as f:
    for line in f:
        m = re.match(r'^\s*- "\.\./\.\./(.+?):(/run/bahmni-lab/bahmni-lab/.+?)"\s*$', line.strip())
        if m:
            mounts.append((m.group(1), m.group(2)))
print(f"mounts parsed: {len(mounts)}")

def md5(p):
    try:
        with open(p, 'rb') as f:
            return hashlib.md5(f.read()).hexdigest()
    except Exception:
        return None

out = []
for rel, dst in mounts:
    lp = os.path.join(repo, rel.replace('/', os.sep))
    out.append((rel, dst, md5(lp)))

with open(r'C:\Users\COMPUTER\Documents\emr\local_mount_md5.txt', 'w') as f:
    for rel, dst, h in out:
        f.write(f"{h or 'MISSING'}  {rel}  {dst}\n")
print("wrote local_mount_md5.txt")

# which git commit matches each remote dashboard JSP (remote md5s known via remote_pull)
gitlog = subprocess.run(['git', '-C', repo, 'log', '--format=%H'], capture_output=True, text=True).stdout.split()
targets = {
    'openelis-jsp/dashboard/labDashboard.jsp': 'labDashboard.jsp',
    'openelis-jsp/dashboard/samplesToCollect.jsp': 'samplesToCollect.jsp',
    'openelis-jsp/dashboard/samplesCollected.jsp': 'samplesCollected.jsp',
    'openelis-jsp/dashboard/sendToBilling.jsp': 'sendToBilling.jsp',
}
remote_md5 = {}
for gitpath, pullname in targets.items():
    rp = os.path.join(repo, 'remote_pull', pullname)
    remote_md5[gitpath] = hashlib.md5(open(rp, 'rb').read()).hexdigest()

for gitpath in targets:
    print(f"\n### {gitpath}  remote_md5={remote_md5[gitpath]}")
    found = None
    for c in gitlog:
        r = subprocess.run(['git', '-C', repo, 'show', f'{c}:{gitpath}'], capture_output=True)
        if r.returncode != 0:
            continue
        if hashlib.md5(r.stdout).hexdigest() == remote_md5[gitpath]:
            found = c
            break
    if found:
        desc = subprocess.run(['git', '-C', repo, 'log', '-1', '--format=%h %ad %s', '--date=short', found],
                              capture_output=True, text=True).stdout.strip()
        print(f"  EXACT MATCH with git commit: {desc}")
    else:
        print("  NO matching git commit -> remote has server-side edits (or history rewritten)")
        # show which commits touch it
        r = subprocess.run(['git', '-C', repo, 'log', '--format=%h %ad', '--date=short', '--', gitpath],
                           capture_output=True, text=True).stdout.strip().split('\n')[:6]
        print("  recent commits:", r)
