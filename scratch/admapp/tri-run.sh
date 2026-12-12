set -e
MODE=$1
TS=$(date +%Y%m%d-%H%M); BK=/opt/emr/backups/triage-subapps-$TS
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
if [ "$MODE" = apply ]; then
  mkdir -p $BK
  docker exec -e MYSQL_PWD="$P" bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces openmrs privilege role_privilege > $BK/privilege-role_privilege.sql </dev/null
  cp /opt/emr/config/openmrs/apps/registration/extension.json /opt/emr/config/openmrs/apps/admin/appPrivilegeRequirements.json /opt/emr/apps/ui/app/registration/initialization.js /opt/emr/apps/ui/app/registration/index.html $BK/
  cp /opt/emr/apps/ui/app/admin/controllers/roleAppManagerController.js /opt/emr/apps/ui/app/admin/views/roleAppManager.html /opt/emr/apps/ui/app/admin/index.html $BK/
  echo "backup $BK ($(wc -c < $BK/privilege-role_privilege.sql) bytes)"
fi
cp /tmp/tri-grant.js /opt/emr/emr-eAPTs/tri-grant.tmp.js
docker exec bahmni-standard-emr-eapts-1 timeout 120 node /app/tri-grant.tmp.js $MODE
rm -f /opt/emr/emr-eAPTs/tri-grant.tmp.js
