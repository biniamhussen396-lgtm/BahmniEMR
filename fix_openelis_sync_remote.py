import subprocess

sql_fix = r"""
-- 1. Sync sequence
SELECT setval('sample_type_test_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM sampletype_test), 1));

-- 2. Specific fix for SSS (Leishmania T) [test_id=1539] -> SSS (Leishmania Test) [sample_type_id=354]
INSERT INTO sampletype_test (id, sample_type_id, test_id, is_panel)
SELECT nextval('sample_type_test_seq'), 354, 1539, false
WHERE NOT EXISTS (SELECT 1 FROM sampletype_test WHERE test_id = 1539);

-- Link panel 257 (SSS (Leishmania Test)) to test 1539 if panel_item is empty
SELECT setval('panel_item_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM panel_item), 1));
INSERT INTO panel_item (id, panel_id, sort_order, test_local_abbrev, lastupdated, test_name, test_id)
SELECT nextval('panel_item_seq'), 257, 1, 'SSS (Leishmania T)', NOW(), 'SSS (Leishmania T)', 1539
WHERE NOT EXISTS (SELECT 1 FROM panel_item WHERE panel_id = 257);

-- 3. Backfill all remaining active tests without a sampletype_test entry
INSERT INTO sampletype_test (id, sample_type_id, test_id, is_panel)
SELECT
  nextval('sample_type_test_seq'),
  CASE
    WHEN t.name ILIKE '%Leishmania%' OR t.name ILIKE '%SSS%' THEN 354
    WHEN t.name ILIKE '%DBS%' THEN 127
    WHEN t.name ILIKE '%sputum%' OR t.name ILIKE '%AFB%' THEN 112
    WHEN t.name ILIKE '%urine%' THEN 342
    WHEN t.name ILIKE '%CD4%' OR t.name ILIKE '%CD-4%' OR t.name ILIKE '%CD-8%'
      OR t.name ILIKE '%hematocrite%' OR t.name ILIKE '%hemoglobin%' OR t.name ILIKE '%haemoglobin%'
      OR t.name ILIKE '%ESR%' OR t.name ILIKE '%platelet%' OR t.name ILIKE '%lymphocyte%'
      OR t.name ILIKE '%neutrophil%' OR t.name ILIKE '%monocyte%' OR t.name ILIKE '%eosinophil%'
      OR t.name ILIKE '%basophil%' OR t.name ILIKE '%reticulocyte%' OR t.name ILIKE '%PLCC%'
      OR t.name ILIKE '%RDW%' OR t.name ILIKE '%MPV%' OR t.name ILIKE '%plasmodium%'
      OR t.name ILIKE '%malaria%' OR t.name ILIKE '%hepatitis%' OR t.name ILIKE '%granulocyte%'
      THEN 341
    ELSE 202
  END,
  t.id,
  false
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE t.is_active = 'Y' AND stt.id IS NULL;

-- 4. Install permanent PostgreSQL triggers so no new test can ever lack a sampletype_test
CREATE OR REPLACE FUNCTION fn_ensure_default_sampletype_for_test()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.is_active = 'Y' THEN
    INSERT INTO sampletype_test (id, sample_type_id, test_id, is_panel)
    SELECT nextval('sample_type_test_seq'), 202, NEW.id, false
    WHERE NOT EXISTS (SELECT 1 FROM sampletype_test WHERE test_id = NEW.id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ensure_default_sampletype_for_test ON test;
CREATE TRIGGER trg_ensure_default_sampletype_for_test
AFTER INSERT ON test
FOR EACH ROW
EXECUTE FUNCTION fn_ensure_default_sampletype_for_test();

CREATE OR REPLACE FUNCTION fn_replace_fallback_sampletype()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.sample_type_id <> 202 THEN
    DELETE FROM sampletype_test
    WHERE test_id = NEW.test_id AND sample_type_id = 202;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_replace_fallback_sampletype ON sampletype_test;
CREATE TRIGGER trg_replace_fallback_sampletype
BEFORE INSERT ON sampletype_test
FOR EACH ROW
EXECUTE FUNCTION fn_replace_fallback_sampletype();

-- 5. Verify count of remaining active tests without sampletype_test
SELECT count(*) AS remaining_without_sampletype
FROM test t
LEFT JOIN sampletype_test stt ON t.id = stt.test_id
WHERE t.is_active = 'Y' AND stt.id IS NULL;

-- 6. Reset retries for failed event 2411 (and 2410) so OpenELIS immediately re-processes patient 471964's encounter
UPDATE failed_events
SET retries = 0
WHERE id IN (2411, 2410)
  AND error_message LIKE '%GroupBySampleTypeFeedProcessor%';
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", "docker exec -i bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims"]
proc = subprocess.run(cmd, input=sql_fix, capture_output=True, text=True)
print("Return code:", proc.returncode)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
