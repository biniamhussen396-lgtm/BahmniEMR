import subprocess, hashlib, os, difflib

repo = r'C:\Users\COMPUTER\Documents\emr'
gitlog = subprocess.run(['git', '-C', repo, 'log', '--format=%H'], capture_output=True, text=True).stdout.split()

def norm(b): return b.replace(b'\r\n', b'\n')

targets = {
    'openelis-jsp/common/banner.jsp': r'C:\Users\COMPUTER\Documents\emr\remote_pull\banner_common.jsp',
    'openelis-jsp/banner.jsp': r'C:\Users\COMPUTER\Documents\emr\remote_pull\banner_top.jsp',
    'openelis-jsp/dashboard/getPatientTestsAndCosts.jsp': r'C:\Users\COMPUTER\Documents\emr\remote_pull\getPatientTestsAndCosts.jsp',
    'openelis-jsp/SystemConfiguration.properties': r'C:\Users\COMPUTER\Documents\emr\remote_pull\SystemConfiguration.properties',
}
# pull happens in the parallel ssh script; here only match
for gitpath, pullpath in targets.items():
    if not os.path.exists(pullpath):
        print(f"{gitpath}: (pull pending)")
        continue
    rmd5 = hashlib.md5(norm(open(pullpath, 'rb').read())).hexdigest()
    found = None
    for c in gitlog:
        r = subprocess.run(['git', '-C', repo, 'show', f'{c}:{gitpath}'], capture_output=True)
        if r.returncode == 0 and hashlib.md5(norm(r.stdout)).hexdigest() == rmd5:
            found = c
            break
    if found:
        desc = subprocess.run(['git', '-C', repo, 'log', '-1', '--format=%h %ad %s', '--date=short', found],
                              capture_output=True, text=True).stdout.strip()
        print(f"{gitpath}: EXACT MATCH -> {desc}")
    else:
        print(f"{gitpath}: NO GIT MATCH -> server-side edited!")

# compose / .env local vs remote
remote_compose = open(r'C:\Users\COMPUTER\Documents\emr\remote_pull\docker-compose.yml.remote', 'rb').read().decode('utf-8', 'replace').splitlines() if os.path.exists(r'C:\Users\COMPUTER\Documents\emr\remote_pull\docker-compose.yml.remote') else None
remote_env = open(r'C:\Users\COMPUTER\Documents\emr\remote_pull\.env.remote', 'rb').read().decode('utf-8', 'replace').splitlines() if os.path.exists(r'C:\Users\COMPUTER\Documents\emr\remote_pull\.env.remote') else None

if remote_compose:
    local_compose = open(os.path.join(repo, 'bahmni-docker', 'bahmni-standard', 'docker-compose.yml'), encoding='utf-8', errors='replace').read().splitlines()
    diff = list(difflib.unified_diff(remote_compose, local_compose, 'REMOTE', 'LOCAL-GIT', lineterm='', n=1))
    print(f"\n### compose diff REMOTE vs LOCAL-GIT: {len(diff)} lines")
    for l in diff[:120]:
        print(l)
else:
    print("\ncompose remote pull pending")

if remote_env:
    local_env = open(os.path.join(repo, 'bahmni-docker', 'bahmni-standard', '.env'), encoding='utf-8', errors='replace').read().splitlines()
    diff = list(difflib.unified_diff(remote_env, local_env, 'REMOTE', 'LOCAL-GIT', lineterm='', n=1))
    print(f"\n### .env diff REMOTE vs LOCAL-GIT: {len(diff)} lines")
    for l in diff[:80]:
        print(l)
else:
    print("\n.env remote pull pending")
