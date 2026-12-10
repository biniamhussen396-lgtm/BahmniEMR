import os, zipfile

needle = b'Unable to convert object into response content'
targets = ('.omod', '.jar', '.war', '.zip')

scan_roots = [
    '/openmrs/data/modules',
    '/usr/local/tomcat/lib',
    '/usr/local/tomcat/webapps/openmrs/WEB-INF/classes',
    '/usr/local/tomcat/webapps/openmrs/WEB-INF/lib',
]

found = []
scanned = 0

def check_zip(p):
    global scanned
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

def check_raw(p):
    try:
        with open(p, 'rb') as f:
            if needle in f.read():
                found.append((p, '(raw)'))
                print('FOUND-RAW', p, flush=True)
    except Exception:
        pass

for root in scan_roots:
    if os.path.isfile(root):
        if root.endswith(targets):
            check_zip(root)
        else:
            check_raw(root)
        continue
    if not os.path.isdir(root):
        print('missing:', root)
        continue
    for dirpath, dirnames, filenames in os.walk(root):
        for fn in filenames:
            p = os.path.join(dirpath, fn)
            if fn.endswith(targets):
                check_zip(p)
            else:
                check_raw(p)

print('scanned', scanned, 'found', len(found))
