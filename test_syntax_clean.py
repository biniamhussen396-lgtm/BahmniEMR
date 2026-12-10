import re
import subprocess
import os

with open('openelis-jsp/sample/samplePatientEntry.jsp', 'r', encoding='utf-8') as f:
    c = f.read()

scripts = re.findall(r'<script[^>]*>(.*?)</script>', c, re.DOTALL | re.IGNORECASE)
for idx, s in enumerate(scripts):
    if len(s.strip()) > 50:
        clean = re.sub(r'<%=.*?%>', '"jsp_val"', s)
        clean = re.sub(r'<bean:message[^>]*/>', '"bean_msg"', clean)
        clean = re.sub(r'""jsp_val""', '"jsp_val"', clean)
        with open('test_spe.js', 'w', encoding='utf-8') as tf:
            tf.write(clean)
        res = subprocess.run(['node', '--check', 'test_spe.js'], capture_output=True, text=True)
        print(f"Script {idx} result: {res.returncode}")
        if res.returncode != 0:
            print(res.stderr[:500])
        else:
            print("Syntax is clean!")

if os.path.exists('test_spe.js'):
    os.remove('test_spe.js')
