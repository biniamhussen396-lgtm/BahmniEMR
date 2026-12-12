set -e
MODE=$1
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2-)
M="docker exec -i -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysql -uopenmrs-user openmrs"
SEL="v.visit_type_id=225 AND v.voided=0 AND v.date_created >= '2026-11-19' AND NOT EXISTS (SELECT 1 FROM encounter e WHERE e.visit_id=v.visit_id)"
cat > /tmp/srw-sel.sql <<SQL
DROP TEMPORARY TABLE IF EXISTS srw_fix;
CREATE TEMPORARY TABLE srw_fix AS
SELECT v.visit_id, v.patient_id, v.date_started, v.date_stopped,
  (SELECT MIN(o.date_started) FROM visit o WHERE o.patient_id=v.patient_id AND o.visit_id<>v.visit_id AND o.voided=0 AND o.date_stopped IS NULL) other_open_start
FROM visit v WHERE $SEL;
SELECT COUNT(*) retype, SUM(date_stopped IS NULL) open_empty, SUM(date_stopped IS NULL AND other_open_start IS NOT NULL) close_these, SUM(date_stopped IS NULL AND other_open_start IS NULL) open_only_visit FROM srw_fix;
SQL
if [ "$MODE" != apply ]; then $M < /tmp/srw-sel.sql; rm -f /tmp/srw-sel.sql; exit 0; fi
BK=/opt/emr/backups/srw-visit-fix-$(date +%Y%m%d-%H%M); mkdir -p $BK
docker exec -e MYSQL_PWD=$P bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --no-tablespaces --single-transaction --skip-triggers --no-create-info openmrs visit --where="visit_type_id=225 AND date_created >= '2026-11-19'" > $BK/visit-rows-before.sql </dev/null
echo "backup $BK $(grep -o '),(' $BK/visit-rows-before.sql | wc -l) rows+"
cat /tmp/srw-sel.sql - <<'SQL' | $M
SET @u := (SELECT user_id FROM users WHERE username='admin' LIMIT 1);
SET @vt := (SELECT visit_type_id FROM visit_type WHERE name='Central Triage 11' AND retired=0);
START TRANSACTION;
UPDATE visit v JOIN srw_fix f ON f.visit_id=v.visit_id
  SET v.date_stopped = GREATEST(v.date_started, LEAST(NOW(), f.other_open_start)), v.changed_by=@u, v.date_changed=NOW()
  WHERE v.date_stopped IS NULL AND f.other_open_start IS NOT NULL;
SELECT ROW_COUNT() closed;
UPDATE visit v JOIN srw_fix f ON f.visit_id=v.visit_id SET v.visit_type_id=@vt, v.changed_by=@u, v.date_changed=NOW();
SELECT ROW_COUNT() retyped;
COMMIT;
SELECT COUNT(*) srw_left_since_nov19 FROM visit WHERE visit_type_id=225 AND voided=0 AND date_created >= '2026-11-19';
SELECT v.visit_id, pi.identifier mrn, v.date_created, v.date_stopped, l.name loc, (SELECT GROUP_CONCAT(DISTINCT et.name) FROM encounter e JOIN encounter_type et ON et.encounter_type_id=e.encounter_type WHERE e.visit_id=v.visit_id AND e.voided=0) encounters
FROM visit v LEFT JOIN patient_identifier pi ON pi.patient_id=v.patient_id AND pi.preferred=1 AND pi.voided=0 LEFT JOIN location l ON l.location_id=v.location_id
WHERE v.visit_type_id=225 AND v.voided=0 AND v.date_created >= '2026-11-19' ORDER BY v.date_created;
SQL
rm -f /tmp/srw-sel.sql
