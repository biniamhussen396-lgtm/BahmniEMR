with open('apps/ui/app/registration/services/patientService.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for idx, line in enumerate(lines):
    if 'get =' in line or 'get=' in line or 'function get' in line:
        for j in range(max(0, idx-5), min(len(lines), idx+30)):
            print(f"{j+1}: {lines[j]}", end='')
