set -e
MODE=$1
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
M="docker exec -i -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysql -uopenmrs-user openmrs"
cp /tmp/ipd-results-gp.js /opt/emr/emr-eAPTs/ipd-results-gp.tmp.js
if [ "$MODE" = sqltest ]; then
  docker exec bahmni-standard-emr-eapts-1 node /app/ipd-results-gp.tmp.js print > /tmp/ipdq.txt
  WARD=$($M -N -e "SELECT uuid FROM location WHERE name='Labor Ward' AND retired=0 LIMIT 1" </dev/null)
  python3 - "$WARD" <<'PY' > /tmp/ipdq.sql
import sys
w=sys.argv[1]; parts=open('/tmp/ipdq.txt').read().split('@@')[1:]
for p in parts:
    name,q=p.split('\n',1)
    print("SELECT '%s' AS q;" % name)
    print(q.replace('${location_uuid}', "'%s'" % w))
PY
  $M -t < /tmp/ipdq.sql | cut -c1-220
  # whole hospital (any ward)
  python3 - <<'PY' > /tmp/ipdq2.sql
parts=open('/tmp/ipdq.txt').read().split('@@')[1:]
for p in parts:
    name,q=p.split('\n',1)
    q=q.replace("join location sel on sel.uuid = ${location_uuid}\n","").replace("and sel.location_id in (bl.location_id, bl1.location_id, bl2.location_id, bl3.location_id)","")
    print("SELECT '%s' AS q, COUNT(*) all_wards FROM (" % name + q.rstrip().rstrip(';') + ") x;")
PY
  $M < /tmp/ipdq2.sql
  rm -f /tmp/ipdq.txt /tmp/ipdq.sql /tmp/ipdq2.sql
else
  if [ "$MODE" = apply ]; then
    BK=/opt/emr/backups/ipd-result-tabs-$(date +%Y%m%d-%H%M); mkdir -p $BK
    cp /opt/emr/config/openmrs/apps/adt/extension.json $BK/
    docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --skip-triggers --no-create-info --replace openmrs global_property --where="property LIKE 'emrapi.sqlSearch.ipd%'" > $BK/global_property-ipd.sql </dev/null
    echo "backup $BK"
  fi
  docker exec bahmni-standard-emr-eapts-1 timeout 170 node /app/ipd-results-gp.tmp.js $MODE
fi
rm -f /opt/emr/emr-eAPTs/ipd-results-gp.tmp.js
