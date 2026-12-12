-- 2026-12-12  Fix "There was an unexpected issue on the server" when saving orders/consultation
--
-- encounterService.js (common/domain/services) attaches a new encounter to the visit returned by the
-- SQL global property emrapi.getLastActiveVisitUuid. That query returned the patient's LAST visit even
-- when it was already stopped (or voided), so OpenMRS rejected the save with
--   "encounterDatetime: The encounter datetime should be between the visit start and stop dates."
-- Now it returns only an open visit; with none, the encounter is sent without a visit and Bahmni opens one.

UPDATE global_property
   SET property_value = 'SELECT
    v.uuid
FROM
    visit v
    INNER JOIN person p ON p.person_id = v.patient_id
WHERE
    p.uuid = ${patientUuid}
    AND v.voided = 0
    AND (v.date_stopped IS NULL OR v.date_stopped > NOW())
ORDER BY
    v.date_started DESC, v.visit_id DESC
LIMIT
    1;',
       description = 'Get the patient''s open (not stopped, not voided) visit UUID; none when the patient has no open visit'
 WHERE property = 'emrapi.getLastActiveVisitUuid';
