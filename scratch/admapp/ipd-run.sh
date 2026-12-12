set -e
MODE=$1
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
if [ "$MODE" = apply ]; then
  BK=/opt/emr/backups/clinical-hide-bedded-$(date +%Y%m%d-%H%M); mkdir -p $BK
  docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --skip-triggers --no-create-info --replace openmrs global_property --where="property LIKE 'emrapi.sqlSearch.%'" > $BK/global_property-sqlSearch.sql </dev/null
  echo "backup $BK $(wc -c < $BK/global_property-sqlSearch.sql) bytes"
fi
cp /tmp/ipd-gp.js /opt/emr/emr-eAPTs/ipd-gp.tmp.js
docker exec bahmni-standard-emr-eapts-1 timeout 120 node /app/ipd-gp.tmp.js $MODE
rm -f /opt/emr/emr-eAPTs/ipd-gp.tmp.js
if [ "$MODE" = apply ]; then
docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysql -uopenmrs-user openmrs -N -e "SELECT DISTINCT p.uuid FROM bed_patient_assignment_map b JOIN person p ON p.person_id=b.patient_id WHERE b.date_stopped IS NULL AND b.voided=0" </dev/null > /opt/emr/emr-eAPTs/bedded.tmp
cat > /opt/emr/emr-eAPTs/ipd-chk.tmp.js <<'JS'
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr'); const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
;(async () => {
  await emr.post(B + '/systemsetting', {})
  const locs = JSON.parse((await emr.get(B + '/location?tag=Login Location&v=custom:(uuid,name)&limit=200')).body).results
  const bedded = new Set(require('fs').readFileSync('/app/bedded.tmp', 'utf8').split('\n').filter(Boolean))
  let tot = 0, bad = 0, err = 0
  for (const l of locs) {
    for (const q of ['activePatientsByProvider', 'activePatients']) {
      const r = await emr.get(B + '/bahmnicore/sql?q=emrapi.sqlSearch.' + q + '&location_uuid=' + l.uuid + '&visit_location_uuid=' + l.uuid + '&provider_uuid=x')
      let rows; try { rows = JSON.parse(r.body) } catch (e) { rows = null }
      if (!Array.isArray(rows)) { err++; if (err < 4) console.log('ERR', q, l.name, String(r.body).slice(0, 200)); continue }
      tot += rows.length; bad += rows.filter(x => bedded.has(x.uuid)).length
    }
  }
  const tri = JSON.parse((await emr.get(B + '/bahmnicore/sql?q=emrapi.sqlSearch.activeTriagedPatients')).body)
  console.log('login locations', locs.length, 'queue rows', tot, 'admitted-in-bed rows still shown', bad, 'errors', err, '| triaged rows', Array.isArray(tri) ? tri.length : tri, '| patients in a bed', bedded.size)
})().catch(e => console.log('ERR', e.message))
JS
docker exec bahmni-standard-emr-eapts-1 timeout 170 node /app/ipd-chk.tmp.js; rm -f /opt/emr/emr-eAPTs/ipd-chk.tmp.js /opt/emr/emr-eAPTs/bedded.tmp
fi
