with open('apps/ui/app/registration/controllers/createCRTriagePatientController.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i in range(40, 120):
    print(f"{i+1}: {lines[i]}", end='')
