import sent_to_elis
import logging


# sample = ['\x02\x02\x02\x02\x02MSH|^~\\&|||||20240211102739||ORU^R01|1|P|2.3.1||||||UNICODE', 'PID|1||^^^^MR', 'PV1|1', 'OBR|1||33|00001^Automated Count^99MRC|||20240209161619|||||||||||||||||HM||||||||Administrator', 'OBX|1|IS|08001^Take Mode^99MRC||O||||||F', 'OBX|2|IS|08002^Blood Mode^99MRC||W||||||F', 'OBX|3|IS|08003^Test Mode^99MRC||CBC+DIFF||||||F', 'OBX|4|IS|01002^Ref Group^99MRC||General||||||F', 'OBX|5|NM|6690-2^WBC^LN||6.95|10*3/uL|4.00-10.00|N|||F', 'OBX|6|NM|704-7^BAS#^LN||0.00|10*3/uL|0.00-0.10|N|||F', 'OBX|7|NM|706-2^BAS%^LN||0.0|%|0.0-1.0|N|||F', 'OBX|8|NM|751-8^NEU#^LN||4.26|10*3/uL|2.00-7.00|N|||F', 'OBX|9|NM|770-8^NEU%^LN||61.2|%|50.0-70.0|N|||F', 'OBX|10|NM|711-2^EOS#^LN||0.12|10*3/uL|0.02-0.50|N|||F', 'OBX|11|NM|713-8^EOS%^LN||1.8|%|0.5-5.0|N|||F', 'OBX|12|NM|731-0^LYM#^LN||2.18|10*3/uL|0.80-4.00|N|||F', 'OBX|13|NM|736-9^LYM%^LN||31.3|%|20.0-40.0|N|||F', 'OBX|14|NM|742-7^MON#^LN||0.39|10*3/uL|0.12-1.20|N|||F', 'OBX|15|NM|5905-5^MON%^LN||5.7|%|3.0-12.0|N|||F', 'OBX|16|NM|789-8^RBC^LN||4.56|10*6/uL|3.50-5.50|N|||F', 'OBX|17|NM|718-7^HGB^LN||12.8|g/dL|11.0-16.0|A|||F', 'OBX|18|NM|787-2^MCV^LN||88.6|fL|80.0-100.0|N|||F', 'OBX|19|NM|785-6^MCH^LN||28.0|pg|27.0-34.0|A|||F', 'OBX|20|NM|786-4^MCHC^LN||31.6|g/dL|32.0-36.0|L~A|||F', 'OBX|21|NM|788-0^RDW-CV^LN||16.1|%|11.0-16.0|H~N|||F', 'OBX|22|NM|21000-5^RDW-SD^LN||54.8|fL|35.0-56.0|N|||F', 'OBX|23|NM|4544-3^HCT^LN||40.4|%|37.0-54.0|N|||F', 'OBX|24|NM|777-3^PLT^LN||344|10*3/uL|100-300|H~N|||F', 'OBX|25|NM|32623-1^MPV^LN||8.5|fL|7.0-11.0|N|||F', 'OBX|26|NM|32207-3^PDW^LN||15.7||9.0-17.0|N|||F', 'OBX|27|NM|10002^PCT^99MRC||2.94|mL/L|1.08-2.82|H~N|||F', 'OBX|28|IS|12015^HGB Interfere^99MRC||T||||||F', '\x1c', 'MSH|^~\\&|||||20240211102740||ORU^R01|2|P|2.3.1||||||UNICODE', 'PID|1||^^^^MR', 'PV1|1', 'OBR|1||Background|00001^Automated Count^99MRC|||20240211095325|||||||||||||||||HM', 'OBX|1|NM|6690-2^WBC^LN||0.02|10*3/uL||N|||F', 'OBX|2|NM|789-8^RBC^LN||0.00|10*6/uL||N|||F', 'OBX|3|NM|718-7^HGB^LN||0.0|g/dL||N|||F', 'OBX|4|NM|4544-3^HCT^LN||0.0|%||N|||F', 'OBX|5|NM|777-3^PLT^LN||1|10*3/uL||N|||F', '\x1c', '\x02\x02']
# cleaned_messages = [message.strip('\x02') for message in sample]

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
                        fields = segment.split('|')
                        segment_name = fields[0]

                        if segment_name == 'MSH':
                            dateTime = fields[6]
                            message_dict["dateTime"] = dateTime
                        if segment_name == 'OBR':
                            sampleId = fields[3]
                            message_dict["sampleId"] = sampleId
                        if segment_name == 'OBX':
                            obx_dict = {"param": "", "value": ""}
                            for element in fields:
                                if '^' in element:
                                    parts = element.split('^')
                                    param = parts[1]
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
