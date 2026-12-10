with open('apps/ui/app/registration/services/patientService.js', 'r', encoding='utf-8') as f:
    text = f.read()

import re
matches = [m.start() for m in re.finditer(r'get\s*:', text)]
for idx in matches:
    print(text[max(0, idx-50):min(len(text), idx+200)])
    print('---')
