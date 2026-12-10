set -e
C=bahmni-standard-emr-eapts-1; E=/opt/emr/bahmni-docker/bahmni-standard/.env
U=$(grep '^OPENMRS_ATOMFEED_USER=' $E | cut -d= -f2- | tr -d "'\""); PW=$(grep '^OPENMRS_ATOMFEED_PASSWORD=' $E | cut -d= -f2- | tr -d "'\"")
docker cp /tmp/apply.js $C:/tmp/apply.js; docker cp /tmp/drugplan.json $C:/tmp/drugplan.json
docker exec -e OM_USER="$U" -e OM_PASS="$PW" $C node /tmp/apply.js $MODE
docker cp $C:/tmp/drug_apply_log.json /tmp/drugcheck/drug_apply_log$MODE.json
