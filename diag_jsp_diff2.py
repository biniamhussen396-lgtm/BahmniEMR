import difflib, os

base = r'C:\Users\COMPUTER\Documents\emr'
for name in ['labDashboard.jsp', 'samplesToCollect.jsp', 'samplesCollected.jsp']:
    l = open(os.path.join(base, 'openelis-jsp', 'dashboard', name), 'rb').read().decode('utf-8', 'replace').splitlines()
    r = open(os.path.join(base, 'remote_pull', name), 'rb').read().decode('utf-8', 'replace').splitlines()
    sm = difflib.SequenceMatcher(None, l, r, autojunk=False)
    print(f"\n######## {name}  (local={len(l)}, remote={len(r)})")
    remote_only_blocks = 0
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag in ('replace', 'insert'):
            remote_only_blocks += 1
            print(f"  [{tag}] REMOTE lines {j1+1}-{j2} (LOCAL {i1+1}-{i2}):")
            for k in range(j1, min(j2, j1 + 12)):
                print(f"    R{j1+1+k-j1}: {r[k][:160]}")
            if j2 - j1 > 12:
                print(f"    ... ({j2-j1} remote lines total)")
    print(f"  => remote-only blocks: {remote_only_blocks}")
