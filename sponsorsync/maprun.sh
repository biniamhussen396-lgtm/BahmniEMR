set -e
C=bahmni-standard-emr-eapts-1; TS=$(date +%Y%m%d-%H%M)
docker cp $C:/app/sponsor-mapping.json /opt/emr/backups/sponsor-mapping-before-$TS.json && echo "backup: /opt/emr/backups/sponsor-mapping-before-$TS.json"
docker cp /tmp/sp4.js $C:/tmp/sp4tmp.js; docker cp /tmp/mapmerge.js $C:/tmp/mapmerge.js; docker cp /tmp/sponsor-entries.json $C:/tmp/sponsor-entries.json
docker exec -w /app $C node /tmp/mapmerge.js
docker cp $C:/app/sponsor-mapping.json /opt/emr/backups/sponsor-mapping-after-$TS.json && echo "copy of new file: /opt/emr/backups/sponsor-mapping-after-$TS.json"
echo "== lookup code"; docker exec $C sed -n 24,30p /app/modules/sponsorMapping.js; docker exec $C sed -n 122,127p /app/modules/sponsorMapping.js
