import subprocess

remote_cmd = r"""
echo "=== ALL TYPE_OF_SAMPLE ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "SELECT id, description, local_abbrev, is_active FROM type_of_sample ORDER BY id;"
echo "=== SSS (Leishmania) IN OPENMRS ==="
docker exec bahmni-standard-openmrsdb-1 mysql -uroot -ppassword openmrs -e "
SELECT c.concept_id, c.uuid, cn.name, cc.name AS class_name
FROM concept c
JOIN concept_name cn ON c.concept_id = cn.concept_id AND cn.voided = 0 AND cn.concept_name_type = 'FULLY_SPECIFIED'
JOIN concept_class cc ON c.class_id = cc.concept_class_id
WHERE c.uuid = '60ad565b-bee2-4254-9267-425f8e6e96de'
   OR c.concept_id IN (SELECT concept_set FROM concept_set cs JOIN concept c2 ON cs.concept_id = c2.concept_id WHERE c2.uuid = '60ad565b-bee2-4254-9267-425f8e6e96de');
"
echo "=== SAMPLETYPE_TEST COLUMNS & SEQ ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -c "\d sampletype_test"
"""

proc = subprocess.run(["plink", "-batch", "-ssh", "-pw", "   ", "bmh@196.189.94.149", remote_cmd], capture_output=True, text=True)
print("STDOUT:\n", proc.stdout)
print("STDERR:\n", proc.stderr)
