import os, zipfile, io

needle = b'birthtime'
roots = ['/tmp/omodules', '/tmp/omrslib', '/tmp/tcatlib']
hits = []

def scan(data, label, depth=0):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except Exception:
        return
    for n in z.namelist():
        try:
            c = z.read(n)
        except Exception:
            continue
        if needle in c:
            hits.append((label, n))
            print('HIT', label, '->', n, flush=True)
        if depth < 3 and n.endswith(('.jar', '.zip')):
            scan(c, label + '!' + n, depth + 1)

for root in roots:
    if not os.path.isdir(root):
        continue
    for dp, dn, fns in os.walk(root):
        for fn in fns:
            if not fn.endswith(('.jar', '.omod', '.war', '.zip')):
                continue
            p = os.path.join(dp, fn)
            try:
                with open(p, 'rb') as f:
                    data = f.read()
            except Exception:
                continue
            scan(data, p)
print('total', len(hits))
