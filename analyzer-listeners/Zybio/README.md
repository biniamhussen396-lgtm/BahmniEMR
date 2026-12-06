# Mindray BC-5150 Data Integration

# Dependencies

sudo apt update
sudo apt install python3.11
sudo apt install python3-pip
pip3 install pytz
pip3 install requests
sudo apt install python3-tk
pip3 install urllib3
sudo apt-get install zenity


cd /home/selamsew/Lisnor/Jijiga/mindray_BC_5000/

chmod +x app/elis_data_sender_ui.py
chmod +x scripts/run_mindray_BC_5000.sh
chmod +x scripts/app_mindray_BC_5000.sh
chmod +x scripts/ichromaii.desktop

sudo cp -r scripts/ichromaii.desktop /usr/share/applications/

sudo gedit /etc/systemd/system/ichromaii.service
vi /var/log/ichromaii.log
sudo systemctl daemon-reload
sudo systemctl start ichromaii
sudo systemctl enable ichromaii
sudo systemctl status ichromaii

sudo chown -R central:central /srv/.qzpm/
sudo chmod +x /srv/.qzpm/

This repository contains a set of Python scripts designed to seamlessly integrate data from a Mindray BC-5150 laboratory machine into an ELIS (Electronic Laboratory Information System) system. The process involves receiving data, parsing and processing messages, and finally sending the processed data to the ELIS system.

## Scripts Overview

### 1. mindray_BC_5150.py

This script establishes a socket connection to the Mindray BC-5150 machine, listens for data, and processes HL7 messages. The processed data is then sent to the \`process_messages.py\` for further processing.

#### Configuration

- The script reads configuration parameters from the \`config.ini\` file, such as \`machine_ip\` and \`machine_port\` for Mindray BC-5150 connection settings.
- Logging settings can be configured in the same \`config.ini\` file under the \[Logging\] section.

#### Usage:

\`\`\`bash
python mindray_BC_5150.py [config_file]
\`\`\`

- \`config_file\` (optional): Path to the configuration file. Default is \`config.ini\`.

### 2. process_messages.py

This script defines a function for processing HL7 messages received from the Mindray BC-5150 machine. It parses the messages and prepares the data for sending to the ELIS system.

### 3. sent_to_elis.py

This script establishes a socket connection to the ELIS system and sends the processed data received from \`mindray_BC_5150.py\`. The script includes a sample dataset for testing.

#### Configuration

- The ELIS system connection details (IP and port) are set in the \`sent_to_elis.py\` script. Update the \`elis_ip\` and \`elis_port\` variables to match your ELIS system.

## Running the Scripts

1. Ensure you have Python3 installed on your system.
2. Install required packages using the following command:

\`\`\`bash
pip install requests urllib3
\`\`\`

3. Run scripts:

\`\`\`bash
python mindray_BC_5150.py [config_file]
\`\`\`

## Notes

- Ensure proper network connectivity between the Mindray BC-5150 machine, the script host, and the ELIS system." > README.md

