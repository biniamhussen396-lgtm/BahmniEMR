with open('apps/ui/app/registration/app.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for idx, line in enumerate(lines):
    if '.state(' in line or 'url:' in line:
        print(f"{idx+1}: {line.strip()}")
