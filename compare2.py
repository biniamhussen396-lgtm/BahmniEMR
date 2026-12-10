import hashlib, os, subprocess, re

repo = r'C:\Users\COMPUTER\Documents\emr'
gitlog = subprocess.run(['git', '-C', repo, 'log', '--format=%H'], capture_output=True, text=True).stdout.split()

def norm(b):
    return b.replace(b'\r\n', b'\n')

remote_md5 = hashlib.md5(norm(open(os.path.join(repo, 'remote_pull', 'samplesToCollect.jsp'), 'rb').read())).hexdigest()
print("remote STC normalized md5:", remote_md5)

found = None
for c in gitlog:
    r = subprocess.run(['git', '-C', repo, 'show', f'{c}:openelis-jsp/dashboard/samplesToCollect.jsp'], capture_output=True)
    if r.returncode != 0:
        continue
    if hashlib.md5(norm(r.stdout)).hexdigest() == remote_md5:
        found = c
        break
if found:
    desc = subprocess.run(['git', '-C', repo, 'log', '-1', '--format=%h %ad %s', '--date=short', found],
                          capture_output=True, text=True).stdout.strip()
    print("EXACT MATCH (normalized):", desc)
else:
    print("still no match -> real server-side edit")
    # compare against HEAD normalized
    r = subprocess.run(['git', '-C', repo, 'show', f'HEAD:openelis-jsp/dashboard/samplesToCollect.jsp'], capture_output=True)
    print("HEAD normalized == remote:", hashlib.md5(norm(r.stdout)).hexdigest() == remote_md5)

# Now: full local-git vs remote-host comparison of all 40 mounts (normalized)
local = {}
for line in open(os.path.join(repo, 'local_mount_md5.txt')):
    h, rel, dst = line.split()
    local[rel] = h
remote = {}
for line in open(os.path.join(repo, 'remote_mount_md5.txt')):
    h, rel, dst = line.split()
    remote[rel] = h

same, diff, missing = [], [], []
for rel in local:
    lh, rh = local.get(rel, 'MISSING'), remote.get(rel, 'MISSING')
    if lh == 'MISSING' or rh == 'MISSING':
        missing.append((rel, lh, rh))
    elif lh == rh:
        same.append(rel)
    else:
        diff.append(rel)

print(f"\n=== IDENTICAL local==remote: {len(same)}")
print(f"=== DIFFERENT: {len(diff)}")
for rel in diff:
    print("   DIFF:", rel)
print(f"=== MISSING side: {len(missing)}")
for rel, lh, rh in missing:
    print("   MISSING:", rel, "local=", lh, "remote=", rh)
