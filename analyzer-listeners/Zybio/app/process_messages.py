import sent_to_elis
import logging


def process_hl7_messages(messages):
    try:
        parsed_messages = []

        if messages:
            for message in messages:
                segments = message.split('\n')  # Assuming segments are terminated by '\n'
                message_dict = {"dateTime": "", "sampleId": "", "obx": []}
                obx_list = message_dict["obx"]

                for segment in segments:
                    if segment:
                        obx_dict = {"param": "", "value": ""}
                        fields = segment.split('|')
                        segment_name = fields[0]

                        if segment_name == 'MSH':
                            dateTime = fields[6]
                            message_dict["dateTime"] = dateTime
                        if segment_name == 'OBR':
                            sampleId = fields[3]
                            message_dict["sampleId"] = sampleId
                        if segment_name == 'OBX':
                            param_full = fields[3]
                            param_parts = param_full.split("^")  # Split using '^'
                            param = param_parts[1] if len(param_parts) > 1 else param_full  # Get the middle part
                            value = fields[5]
                            obx_dict["param"] = param
                            obx_dict["value"] = value
                        obx_list.append(obx_dict)

                parsed_messages.append(message_dict)

            # Adjust the output structure
            result = []
            for entry in parsed_messages:
                obx_entry = entry.pop("obx")
                entry.update({"obx": obx_entry})
                result.append(entry)

            sent_to_elis.connect_to_elis(result)

    except Exception as e:
        logging.error(f"An unexpected error occurred: {e}")
