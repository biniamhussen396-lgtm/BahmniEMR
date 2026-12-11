#!/usr/bin/env python3
# Make eAPTs fully persistent: mount /opt/emr/emr-eAPTs as /app (node_modules in a named volume).
import json, subprocess, sys, time, os, hashlib
APPLY = '--apply' in sys.argv
C = 'bahmni-standard-emr-eapts-1'; HOST = '/opt/emr/emr-eAPTs'; TS = time.strftime('%Y%m%d-%H%M')
BK = f'/opt/emr/backups/eapts-before-full-mount-{TS}'; NMVOL = 'eapts_node_modules'
def sh(*a, check=True):
    r = subprocess.run(list(a), capture_output=True, text=True)
    if check and r.returncode: sys.exit(f"FAILED: {' '.join(a[:5])} -> {r.stderr.strip()[:300]}")
    return r.stdout
def cfiles():
    out = sh('docker', 'exec', C, 'sh', '-c', 'cd /app && find . -path ./node_modules -prune -o -type f -print | sed "s#^\\./##" | while read f; do md5sum "$f"; done')
    return {l.split('  ', 1)[1]: l.split('  ', 1)[0] for l in out.splitlines() if '  ' in l}
def hmd5(p):
    try: return hashlib.md5(open(p, 'rb').read()).hexdigest()
    except FileNotFoundError: return None
I = json.loads(sh('docker', 'inspect', C))[0]; H = I['HostConfig']; cfg = I['Config']
if any(m['Destination'] == '/app' for m in I['Mounts']): print('already fully mounted'); sys.exit(0)
img_env = set(json.loads(sh('docker', 'image', 'inspect', cfg['Image']))[0]['Config'].get('Env') or [])
sh('docker', 'exec', '-u', '0', C, 'sh', '-c', 'rm -f /app/*.tmp.js')
files = cfiles()
todo = [f for f, s in files.items() if not f.startswith('eapts-ui/') and hmd5(os.path.join(HOST, f)) != s]
print('files to bring to the server folder:', len(todo)); [print('  ', f) for f in todo]
nets = I['NetworkSettings']['Networks']; net = list(nets)[0]
aliases = [a for a in (nets[net].get('Aliases') or []) if a != I['Id'][:12]]
snap = f'emr-eapts:state-{TS}'
args = ['docker', 'run', '-d', '--name', C, '--restart', H['RestartPolicy']['Name'] or 'unless-stopped', '--network', net]
for a in aliases: args += ['--network-alias', a]
for p, bs in (H.get('PortBindings') or {}).items():
    for b in bs: args += ['-p', f"{b.get('HostIp') + ':' if b.get('HostIp') else ''}{b['HostPort']}:{p.split('/')[0]}"]
for e in (cfg.get('Env') or []):
    if e not in img_env: args += ['-e', e]
for h in (H.get('ExtraHosts') or []): args += ['--add-host', h]
args += ['-v', f'{HOST}:/app', '-v', f'{NMVOL}:/app/node_modules', '-w', cfg.get('WorkingDir') or '/app', snap] + (cfg.get('Cmd') or [])
print('RUN:', ' '.join(a if not (i and args[i - 1] == '-e') else a.split('=')[0] + '=***' for i, a in enumerate(args)))
if not APPLY: print('DRY RUN - nothing changed'); sys.exit(0)
os.makedirs(BK, exist_ok=True)
for f in todo:
    hp = os.path.join(HOST, f); os.makedirs(os.path.dirname(hp), exist_ok=True)
    if os.path.exists(hp): os.makedirs(os.path.dirname(os.path.join(BK, f)), exist_ok=True); sh('cp', '-p', hp, os.path.join(BK, f))
    sh('docker', 'cp', f'{C}:/app/{f}', hp + '.new'); os.replace(hp + '.new', hp)
bad = [f for f, s in cfiles().items() if not f.startswith('eapts-ui/') and hmd5(os.path.join(HOST, f)) != s]
if bad: sys.exit('ABORT: still different on server folder: ' + ', '.join(bad[:10]))
print('server folder now holds every container file (backups of replaced files in', BK + ')')
sh('docker', 'commit', C, snap); print('snapshot image', snap)
old = f'{C}-old-{TS}'
sh('docker', 'stop', '-t', '20', C); sh('docker', 'rename', C, old); print('old container stopped ->', old)
r = subprocess.run(args, capture_output=True, text=True); ok = r.returncode == 0
if ok:
    time.sleep(15); st = sh('docker', 'inspect', '-f', '{{.State.Status}} {{.State.Restarting}}', C, check=False).strip(); print('new container:', st); ok = st == 'running false'
    if ok:
        chk = sh('docker', 'exec', C, 'sh', '-c', 'test -f /app/node_modules/express/package.json && test -f /app/modules/paymentDetail.js && echo OK', check=False).strip(); print('node_modules + code present:', chk); ok = chk == 'OK'
if not ok:
    print('FAILED -> rolling back', r.stderr[:300]); subprocess.run(['docker', 'rm', '-f', C]); sh('docker', 'rename', old, C); sh('docker', 'start', C); print('rolled back'); sys.exit(1)
print(sh('docker', 'logs', '--tail', '8', C, check=False))
print('mounts:', sh('docker', 'inspect', '-f', '{{range .Mounts}}{{.Source}} -> {{.Destination}}  {{end}}', C))
