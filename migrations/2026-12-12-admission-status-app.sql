-- 2026-12-12  SQL used by Bahmni Admin > Admission & Visit Status (admin/controllers/admissionStatusController.js).
-- Read through /openmrs/ws/rest/v1/bahmnicore/sql?q=<property>. Safe to re-run.
-- Ward = the top-most location tagged 'Admission Location' (same list as Bed Management).

INSERT INTO global_property (property, property_value, description, uuid)
VALUES ('admissionStatus.inpatients', 'WITH
 adm AS (
  SELECT e.patient_id, e.encounter_id, e.encounter_datetime, e.visit_id,
         ROW_NUMBER() OVER (PARTITION BY e.patient_id ORDER BY e.encounter_datetime DESC, e.encounter_id DESC) rn
  FROM encounter e INNER JOIN encounter_type et ON et.encounter_type_id = e.encounter_type
  WHERE e.voided = 0 AND et.name = ''ADMISSION''),
 lastadm AS (SELECT * FROM adm WHERE rn = 1),
 dis AS (
  SELECT e.patient_id, MAX(e.encounter_datetime) last_discharge
  FROM encounter e INNER JOIN encounter_type et ON et.encounter_type_id = e.encounter_type
  WHERE e.voided = 0 AND et.name = ''DISCHARGE'' GROUP BY e.patient_id),
 beds AS (
  SELECT b.patient_id, b.date_started bed_since, bd.bed_number, loc.name room,
         -- Ward = the highest location tagged ''Admission Location'' (what Bed Management lists as wards);
         -- rooms are tagged too, so take the top-most tagged one among bed location, parent, grandparent.
         CASE WHEN EXISTS (SELECT 1 FROM location_tag_map m INNER JOIN location_tag t ON t.location_tag_id = m.location_tag_id
                           WHERE m.location_id = gpar.location_id AND t.name = ''Admission Location'') THEN gpar.name
              WHEN EXISTS (SELECT 1 FROM location_tag_map m INNER JOIN location_tag t ON t.location_tag_id = m.location_tag_id
                           WHERE m.location_id = par.location_id AND t.name = ''Admission Location'') THEN par.name
              WHEN EXISTS (SELECT 1 FROM location_tag_map m INNER JOIN location_tag t ON t.location_tag_id = m.location_tag_id
                           WHERE m.location_id = loc.location_id AND t.name = ''Admission Location'') THEN loc.name
              ELSE COALESCE(par.name, loc.name) END ward,
         ROW_NUMBER() OVER (PARTITION BY b.patient_id ORDER BY b.date_started DESC) rn
  FROM bed_patient_assignment_map b
  INNER JOIN bed bd ON bd.bed_id = b.bed_id
  LEFT JOIN bed_location_map blm ON blm.bed_id = b.bed_id
  LEFT JOIN location loc ON loc.location_id = blm.location_id
  LEFT JOIN location par ON par.location_id = loc.parent_location
  LEFT JOIN location gpar ON gpar.location_id = par.parent_location
  WHERE b.date_stopped IS NULL AND b.voided = 0),
 pop AS (
  SELECT patient_id FROM beds WHERE rn = 1
  UNION
  SELECT la.patient_id FROM lastadm la LEFT JOIN dis d ON d.patient_id = la.patient_id
  WHERE (d.last_discharge IS NULL OR d.last_discharge < la.encounter_datetime)
    AND la.encounter_datetime > NOW() - INTERVAL 90 DAY)
SELECT
  p.uuid AS patientUuid,
  (SELECT pi.identifier FROM patient_identifier pi WHERE pi.patient_id = pop.patient_id AND pi.voided = 0 ORDER BY pi.preferred DESC, pi.patient_identifier_id LIMIT 1) AS identifier,
  (SELECT CONCAT_WS('' '', pn.given_name, pn.middle_name, pn.family_name) FROM person_name pn WHERE pn.person_id = pop.patient_id AND pn.voided = 0 ORDER BY pn.preferred DESC LIMIT 1) AS name,
  p.dead AS dead,
  bd.ward AS ward, bd.room AS room, bd.bed_number AS bed, DATE_FORMAT(bd.bed_since, ''%Y-%m-%d %H:%i'') AS bedSince,
  DATE_FORMAT(la.encounter_datetime, ''%Y-%m-%d %H:%i'') AS admittedAt,
  (SELECT ae.uuid FROM encounter ae WHERE ae.encounter_id = la.encounter_id) AS admEncounterUuid,
  (SELECT l.uuid FROM encounter ae INNER JOIN location l ON l.location_id = ae.location_id WHERE ae.encounter_id = la.encounter_id) AS admLocationUuid,
  -- Time used if an admin closes an admission for a patient who has left: just before the visit ended
  -- (or now, for an open visit), never before the admission itself.
  DATE_FORMAT(GREATEST(COALESCE(av.date_stopped, NOW()) - INTERVAL 1 SECOND, la.encounter_datetime), ''%Y-%m-%dT%H:%i:%s.000'') AS dischargeAt,
  DATE_FORMAT(d.last_discharge, ''%Y-%m-%d %H:%i'') AS lastDischarge,
  CASE WHEN la.patient_id IS NOT NULL AND (d.last_discharge IS NULL OR d.last_discharge < la.encounter_datetime) THEN 1 ELSE 0 END AS activeAdmission,
  av.uuid AS admVisitUuid, avt.name AS admVisitType,
  DATE_FORMAT(av.date_started, ''%Y-%m-%d %H:%i'') AS admVisitStarted,
  DATE_FORMAT(av.date_stopped, ''%Y-%m-%d %H:%i'') AS admVisitStopped,
  CASE WHEN av.date_stopped IS NOT NULL THEN (SELECT u.username FROM users u WHERE u.user_id = av.changed_by) END AS admVisitClosedBy,
  (SELECT COUNT(*) FROM visit ov WHERE ov.patient_id = pop.patient_id AND ov.voided = 0 AND ov.date_stopped IS NULL
     AND (av.visit_id IS NULL OR ov.visit_id <> av.visit_id)) AS otherOpenCount,
  (SELECT GROUP_CONCAT(CONCAT_WS(''|'', ov.uuid, ovt.name, DATE_FORMAT(ov.date_started, ''%Y-%m-%d %H:%i''),
            (SELECT COUNT(*) FROM encounter oe WHERE oe.visit_id = ov.visit_id AND oe.voided = 0),
            (SELECT COUNT(*) FROM encounter oe2 INNER JOIN encounter_type oet ON oet.encounter_type_id = oe2.encounter_type
               WHERE oe2.visit_id = ov.visit_id AND oe2.voided = 0 AND oet.name = ''ADMISSION''))
          ORDER BY ov.date_started DESC SEPARATOR '';;'')
     FROM visit ov INNER JOIN visit_type ovt ON ovt.visit_type_id = ov.visit_type_id
     WHERE ov.patient_id = pop.patient_id AND ov.voided = 0 AND ov.date_stopped IS NULL
       AND (av.visit_id IS NULL OR ov.visit_id <> av.visit_id)) AS otherOpenVisits
FROM pop
INNER JOIN person p ON p.person_id = pop.patient_id
LEFT JOIN beds bd ON bd.patient_id = pop.patient_id AND bd.rn = 1
LEFT JOIN lastadm la ON la.patient_id = pop.patient_id
LEFT JOIN dis d ON d.patient_id = pop.patient_id
LEFT JOIN visit av ON av.visit_id = la.visit_id
LEFT JOIN visit_type avt ON avt.visit_type_id = av.visit_type_id
ORDER BY bd.ward IS NULL, bd.ward, bd.room, bd.bed_number, admittedAt',
        'Admin > Admission & Visit Status: patients in a bed or with an active admission, with admission visit and other open visits', UUID())
ON DUPLICATE KEY UPDATE property_value = VALUES(property_value), description = VALUES(description);

INSERT INTO global_property (property, property_value, description, uuid)
VALUES ('admissionStatus.health', 'SELECT
  (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema = DATABASE() AND trigger_name = ''trg_prevent_close_admission_visit'') AS triggerInstalled,
  (SELECT DATE_FORMAT(created, ''%Y-%m-%d %H:%i'') FROM information_schema.triggers WHERE trigger_schema = DATABASE() AND trigger_name = ''trg_prevent_close_admission_visit'') AS triggerCreated,
  (SELECT CASE WHEN property_value LIKE ''%active_admission%'' THEN ''admission-first''
               WHEN property_value LIKE ''%date_stopped%'' THEN ''open-visits-only'' ELSE ''original (may pick closed visits)'' END
     FROM global_property WHERE property = ''emrapi.getLastActiveVisitUuid'') AS lookupMode,
  (SELECT property_value FROM global_property WHERE property = ''visits.allowOverlappingVisits'') AS allowOverlappingVisits,
  (SELECT DATE_FORMAT(MAX(last_execution_time), ''%Y-%m-%d %H:%i'') FROM scheduler_task_config WHERE name LIKE ''%Close Stale Visits%'') AS staleTaskLastRun,
  DATE_FORMAT(NOW(), ''%Y-%m-%d %H:%i'') AS serverTime',
        'Admin > Admission & Visit Status: safeguard status (trigger, lookup mode)', UUID())
ON DUPLICATE KEY UPDATE property_value = VALUES(property_value), description = VALUES(description);

INSERT INTO global_property (property, property_value, description, uuid)
VALUES ('admissionStatus.recentClosures', 'SELECT DATE_FORMAT(v.date_stopped, ''%Y-%m-%d %H:%i'') AS stoppedAt, vt.name AS visitType, u.username AS closedBy,
  (SELECT pi.identifier FROM patient_identifier pi WHERE pi.patient_id = v.patient_id AND pi.voided = 0 ORDER BY pi.preferred DESC LIMIT 1) AS identifier,
  EXISTS (SELECT 1 FROM encounter e INNER JOIN encounter_type et ON et.encounter_type_id = e.encounter_type WHERE e.visit_id = v.visit_id AND e.voided = 0 AND et.name = ''ADMISSION'') AS hadAdmission,
  EXISTS (SELECT 1 FROM encounter e INNER JOIN encounter_type et ON et.encounter_type_id = e.encounter_type WHERE e.visit_id = v.visit_id AND e.voided = 0 AND et.name = ''DISCHARGE'') AS hadDischarge
FROM visit v INNER JOIN visit_type vt ON vt.visit_type_id = v.visit_type_id LEFT JOIN users u ON u.user_id = v.changed_by
WHERE v.voided = 0 AND v.date_stopped IS NOT NULL AND v.date_changed > NOW() - INTERVAL 1 DAY
  AND EXISTS (SELECT 1 FROM encounter e INNER JOIN encounter_type et ON et.encounter_type_id = e.encounter_type WHERE e.visit_id = v.visit_id AND e.voided = 0 AND et.name = ''ADMISSION'')
ORDER BY v.date_stopped DESC LIMIT 200',
        'Admin > Admission & Visit Status: visits holding an admission closed in the last 24 hours', UUID())
ON DUPLICATE KEY UPDATE property_value = VALUES(property_value), description = VALUES(description);

INSERT INTO global_property (property, property_value, description, uuid)
VALUES ('admissionStatus.availableBeds', 'SELECT b.bed_id AS bedId, b.uuid AS bedUuid, b.bed_number AS bed, loc.name AS room, loc.uuid AS roomUuid,
         CASE WHEN EXISTS (SELECT 1 FROM location_tag_map m INNER JOIN location_tag t ON t.location_tag_id = m.location_tag_id
                           WHERE m.location_id = gpar.location_id AND t.name = ''Admission Location'') THEN gpar.name
              WHEN EXISTS (SELECT 1 FROM location_tag_map m INNER JOIN location_tag t ON t.location_tag_id = m.location_tag_id
                           WHERE m.location_id = par.location_id AND t.name = ''Admission Location'') THEN par.name
              WHEN EXISTS (SELECT 1 FROM location_tag_map m INNER JOIN location_tag t ON t.location_tag_id = m.location_tag_id
                           WHERE m.location_id = loc.location_id AND t.name = ''Admission Location'') THEN loc.name
              ELSE COALESCE(par.name, loc.name) END ward
FROM bed b
INNER JOIN bed_location_map blm ON blm.bed_id = b.bed_id
INNER JOIN location loc ON loc.location_id = blm.location_id AND loc.retired = 0
LEFT JOIN location par ON par.location_id = loc.parent_location
LEFT JOIN location gpar ON gpar.location_id = par.parent_location
WHERE b.voided = 0 AND b.status = ''AVAILABLE''
  AND NOT EXISTS (SELECT 1 FROM bed_patient_assignment_map x WHERE x.bed_id = b.bed_id AND x.date_stopped IS NULL AND x.voided = 0)
ORDER BY ward, room, LENGTH(b.bed_number), b.bed_number',
        'Admin > Admission & Visit Status: free beds with ward and room, for assigning a bed', UUID())
ON DUPLICATE KEY UPDATE property_value = VALUES(property_value), description = VALUES(description);
