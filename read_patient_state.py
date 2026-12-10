with open('apps/ui/app/registration/app.js', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i in range(190, 225):
    print(f"{i+1}: {lines[i]}", end='')
