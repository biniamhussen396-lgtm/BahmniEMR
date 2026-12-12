P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
BK=/opt/emr/backups/ipd-ec-dates-$(date +%Y%m%d-%H%M); mkdir -p $BK
docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --skip-triggers --no-create-info --replace openmrs global_property --where="property LIKE 'emrapi.sqlSearch.ipd%' OR property LIKE 'emrapi.sqlGet.%' OR property LIKE 'bedManagement.sqlGet.%'" > $BK/global_property.sql </dev/null
echo "backup $BK $(wc -c < $BK/global_property.sql) bytes"
docker exec bahmni-standard-emr-eapts-1 timeout 60 node /app/ipd-ecdates.js apply
docker exec bahmni-standard-emr-eapts-1 timeout 60 node /app/ipd-results-gp.tmp.js apply
docker exec bahmni-standard-emr-eapts-1 timeout 60 node /app/v.tmp.js
rm -f /opt/emr/emr-eAPTs/ipd-ecdates.js /opt/emr/emr-eAPTs/ipd-results-gp.tmp.js /opt/emr/emr-eAPTs/v.tmp.js
