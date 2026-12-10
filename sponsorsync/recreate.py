#!/usr/bin/env python3
# Recreate bahmni-standard-emr-eapts-1 from a snapshot of itself, same settings + extra file mounts.
import json, subprocess, sys, time, os
APPLY='--apply' in sys.argv
C='bahmni-standard-emr-eapts-1'; HOST='/opt/emr/emr-eAPTs'; BK='/opt/emr/backups'
NEWF=['sponsor-mapping.json','item-unit-mapping.json','dagu-key-cache.json']
TS=time.strftime('%Y%m%d-%H%M')
def sh(*a,check=True,cap=True):
    r=subprocess.run(list(a),capture_output=cap,text=True)
    if check and r.returncode: raise SystemExit(f"FAILED: {' '.join(a[:4])}... -> {r.stderr.strip()[:400]}")
    return r.stdout.strip() if cap else ''
I=json.loads(sh('docker','inspect',C))[0]; H=I['HostConfig']; cfg=I['Config']
img_env=set(json.loads(sh('docker','image','inspect',cfg['Image']))[0]['Config'].get('Env') or [])
binds=[(m['Source'],m['Destination'],m.get('RW',True)) for m in I['Mounts'] if m['Type']=='bind']
have={d for _,d,_ in binds}
add=[(f'{HOST}/{f}',f'/app/{f}',True) for f in NEWF if f'/app/{f}' not in have]
nets=I['NetworkSettings']['Networks']; net=list(nets)[0]
aliases=[a for a in (nets[net].get('Aliases') or []) if a!=I['Id'][:12]]
args=['docker','run','-d','--name',C,'--restart',H['RestartPolicy']['Name'] or 'no','--network',net]
for a in aliases: args+=['--network-alias',a]
for p,bs in (H.get('PortBindings') or {}).items():
    for b in bs: args+=['-p',f"{b.get('HostIp')+':' if b.get('HostIp') else ''}{b['HostPort']}:{p.split('/')[0]}"]
for e in (cfg.get('Env') or []):
    if e not in img_env: args+=['-e',e]
for h in (H.get('ExtraHosts') or []): args+=['--add-host',h]
for s,d,rw in binds+add: args+=['-v',f"{s}:{d}{'' if rw else ':ro'}"]
if cfg.get('WorkingDir'): args+=['-w',cfg['WorkingDir']]
snap=f'emr-eapts:state-{TS}'
args+=[snap]+(cfg.get('Cmd') or [])
red=[('-e',a.split('=')[0]+'=***') if p=='-e' else (p,a) for p,a in zip(args,args[1:])]
show=' '.join(a if not (i>0 and args[i-1]=='-e') else a.split('=')[0]+'=***' for i,a in enumerate(args))
print('existing bind mounts:',len(binds),'| new mounts:',[d for _,d,_ in add])
print('container user:',repr(cfg.get('User')),'| ')
print('restart:',H['RestartPolicy']['Name'],'| network:',net,aliases,'| ports:',H.get('PortBindings'),'| env vars (non-image):',sum(1 for e in cfg.get('Env') or [] if e not in img_env),'| extra hosts:',H.get('ExtraHosts'))
print('RUN:',show)
if not APPLY: print('DRY RUN - nothing changed'); sys.exit(0)
# 1. copy live files out of the container to the host (backup host versions first)
for f in NEWF:
    hp=f'{HOST}/{f}'
    if os.path.exists(hp): sh('cp','-p',hp,f'{BK}/host-{f}-{TS}')
    sh('docker','cp',f'{C}:/app/{f}',hp+'.new'); os.replace(hp+'.new',hp); os.chmod(hp,0o664)
    print('copied out',f,os.path.getsize(hp),'bytes, owner uid',os.stat(hp).st_uid)
# 2. snapshot
sh('docker','commit',C,snap); print('snapshot image',snap)
# 3. swap
old=f'{C}-old-{TS}'
sh('docker','stop','-t','20',C); sh('docker','rename',C,old); print('old container stopped and renamed to',old)
r=subprocess.run(args,capture_output=True,text=True)
ok=r.returncode==0
if ok:
    time.sleep(12)
    st=sh('docker','inspect','-f','{{.State.Status}} {{.State.Restarting}}',C,check=False); print('new container state:',st)
    ok=st.startswith('running false')
if not ok:
    print('NEW CONTAINER FAILED -> rolling back:',r.stderr[:400]); subprocess.run(['docker','rm','-f',C]); sh('docker','rename',old,C); sh('docker','start',C); print('rolled back to original container'); sys.exit(1)
print(sh('docker','logs','--tail','15',C,check=False))
print('mounts now:',sh('docker','inspect','-f','{{range .Mounts}}{{.Destination}} {{end}}',C))
