import subprocess

remote_script = """
import requests, json

payload = {
    'key': 'testReportKey',
    'report': { 'name': 'Test Diagnostic Report', 'type': 'MRSGeneric', 'dataSet': 'Diagnostic' }
}
r = requests.post('http://localhost:5055/api/reports-manager/save-report', json=payload)
print('Response JSON:', json.dumps(r.json(), indent=2)[:400])
print('In reports?', 'testReportKey' in r.json().get('reports', {}))
r2 = requests.post('http://localhost:5055/api/reports-manager/delete-report', json={'key': 'testReportKey'})
print('Deleted:', r2.status_code)
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", f"python3 -c {subprocess.list2cmdline([remote_script])}"]
res = subprocess.run(cmd, capture_output=True, text=True)
print("STDOUT:\n", res.stdout)
print("STDERR:\n", res.stderr)
