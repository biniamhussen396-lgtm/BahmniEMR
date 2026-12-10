import subprocess

sql_verify = r"""
SELECT setval('sample_type_test_seq', GREATEST((SELECT COALESCE(MAX(id), 1)::bigint FROM sampletype_test), 1::bigint));
SELECT setval('panel_item_seq', GREATEST((SELECT COALESCE(MAX(id), 1)::bigint FROM panel_item), 1::bigint));

DROP TRIGGER IF EXISTS trg_ensure_default_sampletype_for_test ON test;
CREATE TRIGGER trg_ensure_default_sampletype_for_test
AFTER INSERT ON test
FOR EACH ROW
EXECUTE PROCEDURE fn_ensure_default_sampletype_for_test();

DROP TRIGGER IF EXISTS trg_replace_fallback_sampletype ON sampletype_test;
CREATE TRIGGER trg_replace_fallback_sampletype
BEFORE INSERT ON sampletype_test
FOR EACH ROW
EXECUTE PROCEDURE fn_replace_fallback_sampletype();

SELECT id, title, retries, failed_at FROM failed_events WHERE id IN (2411, 2410);

SELECT s.id AS sample_id, s.accession_number, s.entered_date, pt.national_id, pi.identity_data AS patient_id,
       t.name AS test_name, a.status_id, st.name AS status_name
FROM sample s
JOIN sample_human sh ON s.id = sh.samp_id
JOIN patient pt ON sh.patient_id = pt.id
JOIN person p ON pt.person_id = p.id
LEFT JOIN patient_identity pi ON pt.id = pi.patient_id AND pi.identity_data = '471964'
JOIN sample_item si ON s.id = si.samp_id
JOIN analysis a ON si.id = a.sampitem_id
JOIN test t ON a.test_id = t.id
LEFT JOIN status_of_sample st ON a.status_id = st.id
WHERE pt.external_id = 'e55ca6a4-3eb3-48af-a022-b39b3780c132'
   OR pi.identity_data = '471964'
ORDER BY s.id DESC, a.id DESC
LIMIT 20;
"""

cmd = ["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", "docker exec -i bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims"]
proc = subprocess.run(cmd, input=sql_verify, capture_output=True, text=True)
print("Return code:", proc.returncode)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
