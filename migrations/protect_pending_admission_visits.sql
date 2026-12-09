-- Prevent OpenMRS scheduled tasks (daemon, user_id=2) from auto-closing visits
-- that have a pending admission (Admit Patient / Emergency keep disposition or
-- active Admission Payment Status) or active bed assignment until discharged.

DROP TRIGGER IF EXISTS trg_prevent_close_admission_visit;

DELIMITER $$
CREATE TRIGGER trg_prevent_close_admission_visit
BEFORE UPDATE ON visit
FOR EACH ROW
BEGIN
    IF OLD.date_stopped IS NULL
       AND NEW.date_stopped IS NOT NULL
       AND NEW.changed_by = 2 THEN
        IF NOT EXISTS (
            SELECT 1
            FROM encounter e
            INNER JOIN encounter_type et ON e.encounter_type = et.encounter_type_id
            WHERE e.visit_id = OLD.visit_id
              AND e.voided = 0
              AND et.name = 'DISCHARGE'
        ) THEN
            IF EXISTS (
                SELECT 1
                FROM obs o
                INNER JOIN encounter e ON o.encounter_id = e.encounter_id
                INNER JOIN concept c ON o.value_coded = c.concept_id
                WHERE e.visit_id = OLD.visit_id
                  AND e.voided = 0
                  AND o.voided = 0
                  AND c.uuid IN ('d36dd2e4-5e07-11ef-8f7c-0242ac120002', '90a101f4-c953-11f1-acb6-56dac44a4486')
            ) OR EXISTS (
                SELECT 1
                FROM visit_attribute va
                INNER JOIN visit_attribute_type vat ON va.attribute_type_id = vat.visit_attribute_type_id
                WHERE va.visit_id = OLD.visit_id
                  AND va.voided = 0
                  AND vat.name = 'Admission Payment Status'
                  AND va.value_reference IN ('PENDING', 'APPROVED')
            ) OR EXISTS (
                SELECT 1
                FROM bed_patient_assignment_map bpam
                INNER JOIN encounter e ON bpam.encounter_id = e.encounter_id
                WHERE e.visit_id = OLD.visit_id
                  AND bpam.date_stopped IS NULL
                  AND bpam.voided = 0
            ) THEN
                SET NEW.date_stopped = NULL;
            END IF;
        END IF;
    END IF;
END$$
DELIMITER ;

-- Reopen recent admission-pending visits closed by daemon (e.g. Close Stale Visits Task)
-- that have not yet been admitted or discharged.
UPDATE visit v
SET v.date_stopped = NULL,
    v.date_changed = NOW(),
    v.changed_by = 1
WHERE v.voided = 0
  AND v.date_stopped IS NOT NULL
  AND v.changed_by = 2
  AND v.date_started >= DATE_SUB(NOW(), INTERVAL 2 DAY)
  AND EXISTS (
      SELECT 1
      FROM obs o
      INNER JOIN encounter e ON o.encounter_id = e.encounter_id
      INNER JOIN concept c ON o.value_coded = c.concept_id
      WHERE e.visit_id = v.visit_id
        AND e.voided = 0
        AND o.voided = 0
        AND c.uuid IN ('d36dd2e4-5e07-11ef-8f7c-0242ac120002', '90a101f4-c953-11f1-acb6-56dac44a4486')
  )
  AND NOT EXISTS (
      SELECT 1
      FROM encounter e2
      INNER JOIN encounter_type et2 ON e2.encounter_type = et2.encounter_type_id
      WHERE e2.visit_id = v.visit_id
        AND e2.voided = 0
        AND et2.name = 'DISCHARGE'
  );
