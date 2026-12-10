import os, re
res = set()
for root, dirs, files in os.walk('apps/ui/app/appointments'):
    for file in files:
        if file.endswith('.js'):
            with open(os.path.join(root, file), 'r', errors='ignore') as f:
                c = f.read()
                matches = re.findall(r'["\']\.\./([a-zA-Z0-9_\-]+)', c)
                res.update(matches)
print('Relative paths in appointments JS:', sorted(res))
