with open('apps/ui/app/registration/controllers/createCRTriagePatientController.js', 'r', encoding='utf-8') as f:
    text = f.read()

idx = text.find('patientService.create')
print(text[idx-500:idx+2000])
