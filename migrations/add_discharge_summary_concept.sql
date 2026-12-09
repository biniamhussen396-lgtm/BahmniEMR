-- Idempotent migration to ensure Clinical Discharge Summary JSON concept exists in OpenMRS
INSERT INTO concept (retired, datatype_id, class_id, is_set, creator, date_created, uuid)
SELECT 0, 3, 11, 0, 1, NOW(), 'd5c4a700-2026-4d15-8b10-000000000001'
FROM DUAL
WHERE NOT EXISTS (
    SELECT 1 FROM concept WHERE uuid = 'd5c4a700-2026-4d15-8b10-000000000001'
);

INSERT INTO concept_name (concept_id, name, locale, locale_preferred, creator, date_created, concept_name_type, voided, uuid)
SELECT c.concept_id, 'Clinical Discharge Summary JSON', 'en', 1, 1, NOW(), 'FULLY_SPECIFIED', 0, 'd5c4a700-2026-4d15-8b10-000000000002'
FROM concept c
WHERE c.uuid = 'd5c4a700-2026-4d15-8b10-000000000001'
  AND NOT EXISTS (
      SELECT 1 FROM concept_name cn WHERE cn.concept_id = c.concept_id AND cn.voided = 0
  );
