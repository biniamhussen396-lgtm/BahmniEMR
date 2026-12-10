import os, zipfile, sys

roots = ['/var/lib/docker/overlay2']
targets = ('.jar', '.omod', '.war', '.zip')
needle = b'Unable to convert object into response content'
found = 0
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
                            print('FOUND', p, '->', n, flush=True)
                            found += 1
            except Exception:
                # maybe a plain file (e.g. unpacked class)
                try:
                    with open(p, 'rb') as f:
                        if needle in f.read():
                            print('FOUND-RAW', p, flush=True)
                            found += 1
                except Exception:
                    pass
print('scanned', scanned, 'found', found)
