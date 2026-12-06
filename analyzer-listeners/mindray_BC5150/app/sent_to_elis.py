import json
import socket
import sys
import mindray_BC_5000
import requests
import urllib3

urllib3.disable_warnings()


def connect_to_elis(result):
    # print ("yes", result)

    config_path = sys.argv[1] if len(sys.argv) > 1 else "../config/config.ini"
    config = mindray_BC_5000.load_config(config_path)

    elis_ip = config.get("Elis", "elis_ip", fallback="192.168.10.5")
    elis_port = config.getint("Elis", "elis_port", fallback=8052)
    
    try:
        con = socket.create_connection((elis_ip, elis_port), timeout=5)
        con.close()
    except Exception as connection_error:
        print(f"Connection to ELIS failed: {connection_error}")
        store_unsent_data(result, status="unsent")
        return False

    url = config.get("Elis", "end_point", fallback="https://192.168.10.5/openelis/addAnalyzerData")
    machine_name = config.get("Elis", "machine_name", fallback="DxH 800")
    headers = {"Content-type": "application/json"}

    for i, message in enumerate(result[8:-1], start=8):
        if 'obx' in message and message.get('obx'):
            obx_param = message['obx'][0].get('param', '')
            obx_value = message['obx'][0].get('value', '')
            sample_id = result[3].get('sampleId', '')
            date_time = result[0].get('dateTime', '')
            if not obx_param or not sample_id:
                continue

            elis_data = {
                "machineName": machine_name,
                "parameterName": obx_param,
                "result": obx_value,
                "sampleId": sample_id,
                "dateTime": date_time,
            }
            print("elis_data", elis_data)

            try:
                elis_response = requests.post(url, json=elis_data, headers=headers, verify=False)
                elis_response.raise_for_status()
            except requests.exceptions.RequestException as request_error:
                print(f"Failed to send data to ELIS: {request_error}")
                store_unsent_data([elis_data], status="unsent")
                return False

    print("Data sent successfully to ELIS")
    return True

def store_unsent_data(data, status):
    sample_id = data[3].get('sampleId', '')
    data[3]["status"] = status  # Assuming the dictionary at index 3 has the sampleId information

    file_path = "unsent_data.json"
    try:
        with open(file_path, "r") as unsent_file:
            unsent_data_list = json.load(unsent_file)
    except (json.decoder.JSONDecodeError, FileNotFoundError) as e:
        print(f"Error loading unsent_data.json: {e}")
        # Create an empty list if the file doesn't exist
        unsent_data_list = []

    # Check if the sampleId already exists in the unsent_data_list
    existing_sample_ids = {item[3].get('sampleId', '') for item in unsent_data_list}
    if sample_id not in existing_sample_ids:
        unsent_data_list.append(data)

    try:
        with open(file_path, "w") as unsent_file:
            json.dump(unsent_data_list, unsent_file, indent=2)
    except Exception as e:
        print(f"Error writing to unsent_data.json: {e}")

