set -e
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
M="docker exec -i -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysql -uopenmrs-user openmrs"
WARDS="09413e26-2527-446d-b682-e456a9327d14 3adf6698-f892-4ac4-a2fd-7330160ac82b"
BK=/opt/emr/backups/ward-rooms-$(date +%Y%m%d-%H%M); mkdir -p $BK
docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --skip-triggers --no-create-info --replace openmrs bed_location_map --where="location_id IN (SELECT location_id FROM location WHERE uuid IN ('09413e26-2527-446d-b682-e456a9327d14','3adf6698-f892-4ac4-a2fd-7330160ac82b'))" > $BK/bed_location_map-before.sql </dev/null 2>$BK/dump.err || true
echo "backup $BK $(grep -o '),(' $BK/bed_location_map-before.sql | wc -l)+ rows; $(cat $BK/dump.err | head -2)"
cp /tmp/room.js /opt/emr/emr-eAPTs/room.tmp.js
docker exec bahmni-standard-emr-eapts-1 timeout 60 node /app/room.tmp.js $WARDS | tee $BK/rooms.txt
rm -f /opt/emr/emr-eAPTs/room.tmp.js
grep '^ROOM ' $BK/rooms.txt | while read _ W R; do
  echo "UPDATE bed_location_map blm JOIN location w ON w.location_id=blm.location_id AND w.uuid='$W' JOIN location r ON r.uuid='$R' SET blm.location_id=r.location_id; SELECT '$W' ward, ROW_COUNT() beds_moved;" | $M
done
