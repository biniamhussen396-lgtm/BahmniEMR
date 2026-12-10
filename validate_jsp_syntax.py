import re
import subprocess
import os

def check_jsp_js(filepath):
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()

    scripts = re.findall(r'<script[^>]*>(.*?)</script>', content, re.DOTALL | re.IGNORECASE)
    print(f'{filepath}: found {len(scripts)} script tags')

    for idx, s in enumerate(scripts):
        if not s.strip():
            continue
        clean = re.sub(r'<%=.*?%>', '"jsp_val"', s)
        clean = re.sub(r'<%!.*?%>', '', clean, flags=re.DOTALL)
        clean = re.sub(r'<%.*?%>', '', clean, flags=re.DOTALL)

        tmp_js = f'temp_check_{idx}.js'
        with open(tmp_js, 'w', encoding='utf-8') as tf:
            tf.write(clean)

        res = subprocess.run(['node', '--check', tmp_js], capture_output=True, text=True)
        if res.returncode != 0:
            print(f'Script {idx} SYNTAX ERROR in {filepath}:')
            print(res.stderr[:500])
        else:
            print(f'Script {idx} OK')
        try:
            os.remove(tmp_js)
        except:
            pass

check_jsp_js('openelis-jsp/dashboard/samplesToCollect.jsp')
check_jsp_js('openelis-jsp/sample/samplePatientEntry.jsp')
