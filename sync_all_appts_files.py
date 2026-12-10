import os
import subprocess
from run_remote_cmd import run_remote, PSCP, pw, user, host

def upload_file(local_path, remote_path):
    print(f"Uploading {local_path} -> {remote_path}...")
    cmd = [PSCP, "-batch", "-pw", pw, local_path, f"{user}@{host}:{remote_path}"]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"PSCP error: {res.stderr}")
        raise Exception(f"Failed to upload {local_path}")
    print(f"Uploaded {local_path}")

# List of files to upload to /opt/emr/...
files_to_sync = [
    ("apps/ui/app/appointments/index.html", "/opt/emr/apps/ui/app/appointments/index.html"),
    ("apps/ui/app/appointments/views/manage/datePicker.html", "/opt/emr/apps/ui/app/appointments/views/manage/datePicker.html"),
    ("apps/ui/app/appointments/views/manage/newAppointment.html", "/opt/emr/apps/ui/app/appointments/views/manage/newAppointment.html"),
    ("apps/ui/app/appointments/views/manage/weekPicker.html", "/opt/emr/apps/ui/app/appointments/views/manage/weekPicker.html"),
    ("apps/ui/app/appointments/speciality-admin.html", "/opt/emr/apps/ui/app/appointments/speciality-admin.html"),
    ("apps/ui/app/appointments/provider-admin.html", "/opt/emr/apps/ui/app/appointments/provider-admin.html"),
    ("apps/ui/app/appointments/appointmentConfigInitialization.js", "/opt/emr/apps/ui/app/appointments/appointmentConfigInitialization.js"),
    ("apps/ui/app/appointments/services/specialityService.js", "/opt/emr/apps/ui/app/appointments/services/specialityService.js"),
    ("apps/ui/app/common/constants.js", "/opt/emr/apps/ui/app/common/constants.js"),
    ("apps/ui/app/common/displaycontrols/navigationlinks/directives/navigationLinks.js", "/opt/emr/apps/ui/app/common/displaycontrols/navigationlinks/directives/navigationLinks.js"),
    ("apps/ui/app/common/ui-helper/views/goToAppointmentModule.html", "/opt/emr/apps/ui/app/common/ui-helper/views/goToAppointmentModule.html"),
    ("config/openmrs/apps/home/extension.json", "/opt/emr/config/openmrs/apps/home/extension.json"),
    ("config/openmrs/apps/adt/extension.json", "/opt/emr/config/openmrs/apps/adt/extension.json"),
    ("config/openmrs/apps/ipd/extension.json", "/opt/emr/config/openmrs/apps/ipd/extension.json"),
    ("config/openmrs/apps/customDisplayControl/js/customControl.js", "/opt/emr/config/openmrs/apps/customDisplayControl/js/customControl.js"),
]

for local_f, remote_f in files_to_sync:
    # First scp to /tmp/ then move with sudo/bash if needed, or directly if bmh owns /opt/emr
    upload_file(local_f, remote_f)

print("All files synced successfully to /opt/emr!")
