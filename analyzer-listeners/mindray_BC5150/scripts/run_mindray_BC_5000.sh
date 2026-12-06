#!/bin/bash

SERVICE_NAME="listener.service"

# Check if the service is running
IS_RUNNING=$(systemctl is-active --quiet $SERVICE_NAME && echo "true" || echo "false")

# Set the appropriate status message
if [ "$IS_RUNNING" = "true" ]; then
    STATUS="Service is running."
else
    STATUS="Service is not running."
fi

# Show a form dialog with options and status
CHOICE=$(zenity --forms --title="Listener Service Control" --text="$STATUS" \
    --add-combo="Options" --combo-values="Start|Restart|Stop" --height=250 --width=300)

case $CHOICE in
    "Start")
        if [ "$IS_RUNNING" = "false" ]; then
            systemctl start $SERVICE_NAME
            zenity --info --text="Service started successfully."
        else
            zenity --info --text="Service is already running."
        fi
        ;;
    "Restart")
        systemctl restart $SERVICE_NAME
        zenity --info --text="Service restarted successfully."
        ;;
    "Stop")
        if [ "$IS_RUNNING" = "true" ]; then
            systemctl stop $SERVICE_NAME
            zenity --info --text="Service stopped successfully."
        else
            zenity --info --text="Service is not running."
        fi
        ;;
    *)
        zenity --error --text="Invalid option."
        exit 1
        ;;
esac
