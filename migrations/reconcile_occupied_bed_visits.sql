-- Reconcile active ward bed assignments whose admission visit was prematurely closed
-- (e.g. by Link Patient or scheduled visit-closing tasks) while the bed remained occupied.
-- Safe and idempotent: only reopens visits linked to an active (non-voided, unstopped) bed assignment.

UPDATE visit v
INNER JOIN encounter e ON e.visit_id = v.visit_id AND e.voided = 0
INNER JOIN bed_patient_assignment_map bpam ON bpam.encounter_id = e.encounter_id
SET v.date_stopped = NULL,
    v.date_changed = NOW(),
    v.changed_by = 1
WHERE bpam.date_stopped IS NULL
  AND bpam.voided = 0
  AND v.voided = 0
  AND v.date_stopped IS NOT NULL;
