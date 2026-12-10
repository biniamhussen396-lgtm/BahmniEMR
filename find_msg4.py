import os, zipfile, io

needle = b'Unable to convert object into response content'
roots = ['/tmp/omodules', '/tmp/omrslib', '/tmp/tcatlib']

def scan_zip_bytes(data, label, depth=0):
    hits = []
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except Exception:
        return hits
    for n in z.namelist():
        try:
            c = z.read(n)
        except Exception:
            continue
        if needle in c:
            hits.append((label, n))
            print('FOUND', label, '->', n, flush=True)
        if depth < 2 and (n.endswith('.jar') or n.endswith('.zip')):
            hits.extend(scan_zip_bytes(c, label + '!' + n, depth + 1))
    return hits

total = []
for root in roots:
    for dirpath, dirnames, filenames in os.walk(root):
        for fn in filenames:
            p = os.path.join(dirpath, fn)
            if not fn.endswith(('.jar', '.omod', '.war', '.zip')):
                continue
            try:
                with open(p, 'rb') as f:
                    data = f.read()
            except Exception:
                continue
            total.extend(scan_zip_bytes(data, p))
print('found', len(total))
