set -e
MODE=$1
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
M="docker exec -i -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysql -uopenmrs-user openmrs"
SEL=$(cat <<'SQL'
DROP TEMPORARY TABLE IF EXISTS stale;
CREATE TEMPORARY TABLE stale AS
SELECT v.visit_id adm_visit, va.visit_attribute_id attr_id, v.patient_id,
  MIN(d.encounter_datetime) dis_at,
  (SELECT MAX(x.encounter_datetime) FROM encounter x WHERE x.visit_id=v.visit_id AND x.voided=0) last_enc
FROM visit v
JOIN visit_attribute va ON va.visit_id=v.visit_id AND va.value_reference='Admitted' AND va.voided=0
JOIN visit_attribute_type vat ON vat.visit_attribute_type_id=va.attribute_type_id AND vat.name='Admission Status'
JOIN encounter d ON d.patient_id=v.patient_id AND d.encounter_type=4 AND d.voided=0 AND d.visit_id<>v.visit_id
 AND d.encounter_datetime > (SELECT MAX(a.encounter_datetime) FROM encounter a WHERE a.visit_id=v.visit_id AND a.encounter_type=3 AND a.voided=0)
WHERE v.date_stopped IS NULL AND v.voided=0
  AND NOT EXISTS (SELECT 1 FROM bed_patient_assignment_map b WHERE b.patient_id=v.patient_id AND b.date_stopped IS NULL AND b.voided=0)
GROUP BY v.visit_id, va.visit_attribute_id, v.patient_id;
SELECT COUNT(*) found, SUM(last_enc > dis_at) skipped_has_care_after_discharge FROM stale;
SELECT pi.identifier mrn, s.adm_visit, s.dis_at, s.last_enc FROM stale s JOIN patient_identifier pi ON pi.patient_id=s.patient_id AND pi.preferred=1 AND pi.voided=0 WHERE s.last_enc > s.dis_at;
DELETE FROM stale WHERE last_enc > dis_at;
SQL
)
if [ "$MODE" != apply ]; then echo "$SEL" | $M; exit 0; fi
BK=/opt/emr/backups/stale-admissions-$(date +%Y%m%d-%H%M); mkdir -p $BK
echo "$SEL
SELECT CONCAT('ID:', adm_visit) FROM stale;" | $M -N | grep '^ID:' | cut -c4- > $BK/visit_ids.txt
IDS=$(paste -sd, $BK/visit_ids.txt)
docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --skip-triggers --no-create-info --replace openmrs visit --where="visit_id IN ($IDS)" > $BK/visit-before.sql </dev/null
docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --skip-triggers --no-create-info --replace openmrs visit_attribute --where="visit_id IN ($IDS)" > $BK/visit_attribute-before.sql </dev/null
echo "backup $BK ($(wc -l < $BK/visit_ids.txt) visits)"
echo "$SEL
SET @u := (SELECT user_id FROM users WHERE username='admin' LIMIT 1);
START TRANSACTION;
UPDATE visit_attribute va JOIN stale s ON s.attr_id=va.visit_attribute_id SET va.value_reference='Discharged', va.changed_by=@u, va.date_changed=NOW();
SELECT ROW_COUNT() attributes_set_discharged;
UPDATE visit v JOIN stale s ON s.adm_visit=v.visit_id SET v.date_stopped=GREATEST(v.date_started, s.dis_at, IFNULL(s.last_enc, s.dis_at)), v.changed_by=@u, v.date_changed=NOW();
SELECT ROW_COUNT() visits_closed;
COMMIT;
SELECT COUNT(*) admitted_open_visits_now, SUM(NOT EXISTS(SELECT 1 FROM bed_patient_assignment_map b WHERE b.patient_id=v.patient_id AND b.date_stopped IS NULL AND b.voided=0)) still_without_bed FROM visit v JOIN visit_attribute va ON va.visit_id=v.visit_id AND va.value_reference='Admitted' AND va.voided=0 WHERE v.date_stopped IS NULL AND v.voided=0;" | $M
