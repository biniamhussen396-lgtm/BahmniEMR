import json
import requests
import urllib3
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

BASE = "https://196.189.94.149"

print("[1] Testing GET /backup-api/main-diagnosis-config...")
r = requests.get(f"{BASE}/backup-api/main-diagnosis-config", verify=False, timeout=10)
print(f"Status: {r.status_code}")
print("Config:", r.json())
assert r.status_code == 200, "GET failed"

print("\n[2] Testing POST /backup-api/main-diagnosis-config (setting isMandatory=True)...")
payload = {
    "enabled": True,
    "isMandatory": True,
    "requireOccurrence": True,
    "allowNonCoded": False,
    "enforceSingle": True,
    "defaultCodeFilter": "All"
}
r2 = requests.post(f"{BASE}/backup-api/main-diagnosis-config", json=payload, verify=False, timeout=10)
print(f"Status: {r2.status_code}")
print("Response:", r2.json())
assert r2.status_code == 200 and r2.json().get("success"), "POST failed"

print("\n[3] Testing GET again to verify persistence of isMandatory=True...")
r3 = requests.get(f"{BASE}/backup-api/main-diagnosis-config", verify=False, timeout=10)
assert r3.json().get("isMandatory") == True, "Persistence check failed"
print("Persistence verified: isMandatory is True")

print("\n[4] Testing GET /bahmni_config/openmrs/apps/admin/extension.json...")
r_ext = requests.get(f"{BASE}/bahmni_config/openmrs/apps/admin/extension.json", verify=False, timeout=10)
print(f"Status: {r_ext.status_code}")
ext_data = r_ext.json()
assert "mainDiagnosisConfig" in ext_data, "mainDiagnosisConfig missing in admin extension.json"
print("Found extension:", ext_data["mainDiagnosisConfig"])

print("\n[5] Testing GET static /bahmni_config/openmrs/apps/clinical/mainDiagnosisConfig.json...")
r_stat = requests.get(f"{BASE}/bahmni_config/openmrs/apps/clinical/mainDiagnosisConfig.json", verify=False, timeout=10)
print(f"Status: {r_stat.status_code}")
print("Static config:", r_stat.json())
assert r_stat.status_code == 200, "Static clinical config not accessible"

print("\n[ALL CONFIG & ADMIN APIS VERIFIED OK!]")
