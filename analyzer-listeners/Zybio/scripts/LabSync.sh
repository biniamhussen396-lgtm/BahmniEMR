#!/bin/bash

# Display a Zenity dialog with two buttons
choice=$(zenity --list \
                --title="LabSync Control" \
                --text="Choose an action:" \
                --column="Action" "Check Listener Service" "Run Unsent Data Loader" \
                --ok-label="Select" \
                --cancel-label="Cancel" \
                --separator=" " \
                --width=300 \
                --height=150)

# Check the user's choice and execute the corresponding command
case "$choice" in
    "Check Listener Service")
        /srv/.qzpm/Zybio/scripts/run_LabSync.sh
        ;;
    "Run Unsent Data Loader")
        /usr/bin/python3 /srv/.qzpm/Zybio/app/elis_data_sender_ui.py
        ;;
    *)
        # Do nothing if the user cancels or closes the dialog
        ;;
esac
