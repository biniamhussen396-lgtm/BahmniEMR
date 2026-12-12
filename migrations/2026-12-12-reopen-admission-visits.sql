-- 2026-12-12  One-off repair: patients in a ward bed whose latest ADT encounter is ADMISSION but whose
-- admission visit was closed -> reopen that admission visit (they are active in their ward again).
DROP TABLE IF EXISTS zz_reopen_admission;
CREATE TABLE zz_reopen_admission AS
SELECT x.patient_id, x.visit_id, x.encounter_datetime admitted
  FROM (SELECT e.patient_id, e.visit_id, e.encounter_datetime, et.name adt,
               ROW_NUMBER() OVER (PARTITION BY e.patient_id ORDER BY e.encounter_datetime DESC, e.encounter_id DESC) rn
          FROM encounter e JOIN encounter_type et ON et.encounter_type_id = e.encounter_type
         WHERE e.voided = 0 AND et.name IN ('ADMISSION','DISCHARGE')) x
  JOIN visit v ON v.visit_id = x.visit_id
 WHERE x.rn = 1 AND x.adt = 'ADMISSION'
   AND v.date_stopped IS NOT NULL AND v.voided = 0
   AND EXISTS (SELECT 1 FROM bed_patient_assignment_map b WHERE b.patient_id = x.patient_id AND b.date_stopped IS NULL AND b.voided = 0)
   AND NOT EXISTS (SELECT 1 FROM person p WHERE p.person_id = x.patient_id AND p.dead = 1);

SELECT 'to reopen' k, COUNT(*) n FROM zz_reopen_admission;
SELECT v.* FROM visit v JOIN zz_reopen_admission r ON r.visit_id = v.visit_id;   -- backup (captured to file)

UPDATE visit v JOIN zz_reopen_admission r ON r.visit_id = v.visit_id
   SET v.date_stopped = NULL,
       v.changed_by = (SELECT user_id FROM users WHERE username = 'admin'), v.date_changed = UTC_TIMESTAMP();
SELECT 'reopened' k, ROW_COUNT() n;
DROP TABLE zz_reopen_admission;
