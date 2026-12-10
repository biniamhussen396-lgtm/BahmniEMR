import os, zipfile

needle = b'Unable to convert object into response content'
targets = ('.omod', '.jar', '.war', '.zip')
roots = ['/tmp/omodules', '/tmp/tcatlib', '/tmp/omrslib']
found = []
scanned = 0
for root in roots:
    for dirpath, dirnames, filenames in os.walk(root):
        for fn in filenames:
            if not fn.endswith(targets):
                continue
            p = os.path.join(dirpath, fn)
            scanned += 1
            try:
                with zipfile.ZipFile(p) as z:
                    for n in z.namelist():
                        try:
                            c = z.read(n)
                        except Exception:
                            continue
                        if needle in c:
                            found.append((p, n))
                            print('FOUND', p, '->', n, flush=True)
            except Exception:
                pass
print('scanned', scanned, 'found', len(found))
