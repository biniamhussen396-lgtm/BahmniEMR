with open('apps/ui/app/registration/controllers/editPatientController.js', 'r', encoding='utf-8') as f:
    text = f.read()

idx = text.find('getPatientPromise')
print(text[idx:idx+2500])
