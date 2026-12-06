
import requests
from datetime import datetime

# OpenELIS endpoint
url = "http://192.168.10.5:8052/openelis/addAnalyzerData"

# Analyzer name and sample details
machine_name = "DxH 800"
sample_id = "05122026013"

current_datetime = datetime.now()
formated_datetime = current_datetime.strftime("%y-%m-%dT%H:%M")

# Parameters and units matching analyzer_test_map
test_units = {
    # White blood cells
    "WBC": "10^3/uL",

    # White blood cell differential - percentages
    "NEU%": "%",
    "LYM%": "%",
    "MON%": "%",
    "EOS%": "%",
    "BAS%": "%",

    # White blood cell differential - absolute counts
    "NEU#": "10^3/uL",
    "LYM#": "10^3/uL",
    "MON#": "10^3/uL",
    "EOS#": "10^3/uL",
    "BAS#": "10^3/uL",

    # Red blood cells
    "RBC": "10^6/uL",
    "HGB": "g/dL",
    "HCT": "%",
    "MCV": "fL",
    "MCH": "pg",
    "MCHC": "g/dL",
    "RDW-CV": "%",
    "RDW-SD": "fL",

    # Platelets
    "PLT": "10^3/uL",
    "MPV": "fL",
    "PDW": "fL",
    "PCT": "%",
    "PLCC": "10^3/uL",
    "PLCR": "%"
}

# Dummy results
dummy_results = {
    # White blood cells
    "WBC": "9.8",

    # White blood cell differential - percentages
    "NEU%": "59.5",
    "LYM%": "24.8",
    "MON%": "8.2",
    "EOS%": "5.0",
    "BAS%": "2.5",

    # White blood cell differential - absolute counts
    "NEU#": "5.9",
    "LYM#": "2.4",
    "MON#": "0.8",
    "EOS#": "0.5",
    "BAS#": "0.2",

    # Red blood cells
    "RBC": "3.93",
    "HGB": "9.8",
    "HCT": "27.3",
    "MCV": "69.7",
    "MCH": "24.9",
    "MCHC": "35.8",
    "RDW-CV": "19.9",
    "RDW-SD": "44.9",

    # Platelets
    "PLT": "362",
    "MPV": "8.0",
    "PDW": "10.5",
    "PCT": "0.28",
    "PLCC": "68",
    "PLCR": "18.9"
}

# Send POST request for each parameter
for parameter, unit in test_units.items():
    payload = {
        "machineName": machine_name,
        "parameterName": parameter,
        "result": dummy_results[parameter],
        "sampleId": sample_id,
        "dateTime": formated_datetime
    }

    try:
        response = requests.post(url, json=payload, timeout=5)

        if response.status_code == 200:
            print(f"✅ Sent {parameter}: {payload['result']} {unit}")
        else:
            print(
                f"⚠️ Failed {parameter}: "
                f"{response.status_code} - {response.text}"
            )

    except requests.RequestException as e:
        print(f"❌ Error sending {parameter}: {e}")
