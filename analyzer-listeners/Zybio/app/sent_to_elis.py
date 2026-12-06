import configparser
import json
import os
import socket
import requests
import urllib3
from datetime import datetime

urllib3.disable_warnings()


def _load_elis_config():
    cfg = configparser.ConfigParser()
    cfg_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "config.ini")
    cfg.read(cfg_path)
    return {
        "machine_name": cfg.get("Elis", "machine_name", fallback="Advia 560"),
        "elis_ip": cfg.get("Elis", "elis_ip", fallback="192.168.10.5"),
        "elis_port": cfg.getint("Elis", "elis_port", fallback=8052),
        "end_point": cfg.get("Elis", "end_point", fallback="https://192.168.10.5/openelis/addAnalyzerData"),
    }


def connect_to_elis(result):
    current_datetime = datetime.now()
    formated_datetime = current_datetime.strftime("%y-%m-%dT%H:%M")

    elis_cfg = _load_elis_config()
    elis_ip = elis_cfg["elis_ip"]
    elis_port = elis_cfg["elis_port"]

    try:
        elis = socket.create_connection((elis_ip, elis_port), timeout=5)
        elis.close()
    except Exception as connection_error:
        print(f"Connection to ELIS failed: {connection_error}")
        store_unsent_data(result, status="unsent")
        return False

    url = elis_cfg["end_point"]
    machine_name = elis_cfg["machine_name"]
    headers = {"Content-type": "application/json"}

    for i, message in enumerate(result[4:], start=5):
        if 'obx' in message and message.get('obx'):
            obx_param = message['obx'][0].get('param', '')
            obx_value = message['obx'][0].get('value', '')
            sample_id = result[3].get('sampleId', '')
            if not obx_param or not sample_id:
                continue

            elis_data = {
                "machineName": machine_name,
                "parameterName": obx_param,
                "result": obx_value,
                "sampleId": sample_id,
                "dateTime": formated_datetime,
            }
            print(elis_data)

            try:
                elis_response = requests.post(url, json=elis_data, headers=headers, verify=False)
                print(elis_response)
                print("Data sent successfully to ELIS")
            except requests.exceptions.RequestException as request_error:
                print(f"Failed to send data to ELIS: {request_error}")
                store_unsent_data([elis_data], status="unsent")
                return False

    
    return True

def store_unsent_data(data, status):
    sample_id = data[3].get('sampleId', '')
    data[3]["status"] = status  # Assuming the dictionary at index 3 has the sampleId information

    file_path = "/srv/.qzpm/Zybio/app/unsent_data.json"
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

