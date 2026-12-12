-- 2026-12-12  Admitted patients keep an active admission until they are discharged.
--
-- Problem: an admitted patient's visit was closed while the patient was still in a ward bed
--   * when staff started another visit (OBS OR, Liaison, ...) - starting a visit closes the current one
--   * manually, or by the daily "Close Stale Visits" job
-- After that the ward shows the patient but orders/consultations fail ("unexpected issue on the server").
-- The earlier trigger only covered the daily job (changed_by = 2) and only a bed assigned in the same visit.
--
-- Rule now: a visit that holds an ADMISSION encounter cannot be closed until the patient has a DISCHARGE
-- encounter at or after that admission (or the patient is recorded as dead). The close is ignored
-- (date_stopped stays NULL); everything else in the update is kept. The old checks for the daily job
-- (pending admission request / payment status / open bed in the visit) are kept as they were.

DROP TRIGGER IF EXISTS trg_prevent_close_admission_visit;

DELIMITER $$
CREATE TRIGGER trg_prevent_close_admission_visit
BEFORE UPDATE ON visit
FOR EACH ROW
BEGIN
    DECLARE last_admission DATETIME;

    IF OLD.date_stopped IS NULL AND NEW.date_stopped IS NOT NULL AND NEW.voided = 0 THEN

        -- 1. active admission in this visit, not discharged yet, patient alive
        SELECT MAX(e.encounter_datetime) INTO last_admission
          FROM encounter e
          JOIN encounter_type et ON et.encounter_type_id = e.encounter_type
         WHERE e.visit_id = OLD.visit_id AND e.voided = 0 AND et.name = 'ADMISSION';

        IF last_admission IS NOT NULL
           AND NOT EXISTS (
               SELECT 1 FROM encounter d
                 JOIN encounter_type dt ON dt.encounter_type_id = d.encounter_type
                WHERE d.patient_id = OLD.patient_id AND d.voided = 0 AND dt.name = 'DISCHARGE'
                  AND d.encounter_datetime >= last_admission)
           AND NOT EXISTS (SELECT 1 FROM person p WHERE p.person_id = OLD.patient_id AND p.dead = 1)
        THEN
            SET NEW.date_stopped = NULL;

        -- 2. previous rules for the daily Close Stale Visits job (daemon, user_id 2)
        ELSEIF NEW.changed_by = 2
           AND NOT EXISTS (
               SELECT 1 FROM encounter e
                 JOIN encounter_type et ON e.encounter_type = et.encounter_type_id
                WHERE e.visit_id = OLD.visit_id AND e.voided = 0 AND et.name = 'DISCHARGE')
           AND (
               EXISTS (
                   SELECT 1 FROM obs o
                     JOIN encounter e ON o.encounter_id = e.encounter_id
                     JOIN concept c ON o.value_coded = c.concept_id
                    WHERE e.visit_id = OLD.visit_id AND e.voided = 0 AND o.voided = 0
                      AND c.uuid IN ('d36dd2e4-5e07-11ef-8f7c-0242ac120002', '90a101f4-c953-11f1-acb6-56dac44a4486'))
               OR EXISTS (
                   SELECT 1 FROM visit_attribute va
                     JOIN visit_attribute_type vat ON va.attribute_type_id = vat.visit_attribute_type_id
                    WHERE va.visit_id = OLD.visit_id AND va.voided = 0
                      AND vat.name = 'Admission Payment Status' AND va.value_reference IN ('PENDING', 'APPROVED'))
               OR EXISTS (
                   SELECT 1 FROM bed_patient_assignment_map bpam
                     JOIN encounter e ON bpam.encounter_id = e.encounter_id
                    WHERE e.visit_id = OLD.visit_id AND bpam.date_stopped IS NULL AND bpam.voided = 0))
        THEN
            SET NEW.date_stopped = NULL;
        END IF;
    END IF;
END$$
DELIMITER ;

-- Visit used for new orders/consultations (encounterService.js): the patient's open visit,
-- preferring the open visit that holds the admission.
-- v2 (2026-12-12 07:36): wrapped in a derived table. bahmnicore/sql returned the newest visit
-- with the first version (ORDER BY EXISTS ... was not honoured through the API). Also an admission
-- only counts while no DISCHARGE follows it.
UPDATE global_property
   SET property_value = 'SELECT x.uuid FROM (
  SELECT v.uuid, v.date_started, v.visit_id,
    (SELECT COUNT(*) FROM encounter a INNER JOIN encounter_type at ON at.encounter_type_id = a.encounter_type
      WHERE a.visit_id = v.visit_id AND a.voided = 0 AND at.name = ''ADMISSION''
        AND NOT EXISTS (SELECT 1 FROM encounter d INNER JOIN encounter_type dt ON dt.encounter_type_id = d.encounter_type
                        WHERE d.patient_id = v.patient_id AND d.voided = 0 AND dt.name = ''DISCHARGE''
                          AND d.encounter_datetime >= a.encounter_datetime)) AS active_admission
  FROM visit v INNER JOIN person p ON p.person_id = v.patient_id
  WHERE p.uuid = ${patientUuid} AND v.voided = 0 AND (v.date_stopped IS NULL OR v.date_stopped > NOW())
) x
ORDER BY (x.active_admission > 0) DESC, x.date_started DESC, x.visit_id DESC
LIMIT 1',
       description = 'Get the patient''s open visit UUID (a visit with an active admission first); none when the patient has no open visit'
 WHERE property = 'emrapi.getLastActiveVisitUuid';
