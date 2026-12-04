-- 1. Create Visit Attribute Type: Admission Payment Status
INSERT INTO visit_attribute_type
    (name, description, datatype, datatype_config, min_occurs, max_occurs, creator, date_created, retired, uuid)
SELECT
    'Admission Payment Status',
    'Payment gate status for IPD admission deposit: PENDING, APPROVED, EXHAUSTED, DISCHARGE_CLEARED',
    'org.openmrs.customdatatype.datatype.FreeTextDatatype',
    NULL,
    0,
    1,
    1,
    NOW(),
    0,
    'a1d2e3f4-5b6c-4d7e-8f9a-0b1c2d3e4f50'
FROM DUAL
WHERE NOT EXISTS (
    SELECT 1 FROM visit_attribute_type
    WHERE uuid = 'a1d2e3f4-5b6c-4d7e-8f9a-0b1c2d3e4f50'
       OR name = 'Admission Payment Status'
);

-- 1b. Create OpenMRS Location for Admission Deposit Shop
INSERT INTO location (name, description, creator, date_created, retired, uuid)
SELECT 'Admission Deposit', 'Admission Advance Deposit Billing Shop', 1, NOW(), 0, 'b2c3d4e5-6f7a-4b8c-9d0e-1f2a3b4c5d6e'
FROM DUAL
WHERE NOT EXISTS (
    SELECT 1 FROM location WHERE name = 'Admission Deposit'
);

-- 2. Gate Bed Management "To Admit" tab: only show patients with Admission Payment Status = 'APPROVED'
UPDATE global_property
SET property_value = 'select distinct concat(pn.given_name,'' '', ifnull(pn.family_name,'''')),
        pi.identifier as identifier,
        concat("",p.uuid) as uuid,
        concat("",v.uuid) as activeVisitUuid
        from visit v
        join person_name pn on v.patient_id = pn.person_id and pn.voided = 0 AND v.voided = 0
        join patient_identifier pi on v.patient_id = pi.patient_id
        join patient_identifier_type pit on pi.identifier_type = pit.patient_identifier_type_id
        join global_property gp on gp.property="bahmni.primaryIdentifierType" and gp.property_value=pit.uuid
        join person p on v.patient_id = p.person_id
        join encounter e on v.visit_id = e.visit_id
        join obs o on e.encounter_id = o.encounter_id and o.voided = 0
        join concept c on o.value_coded = c.concept_id
        join concept_name cn on c.concept_id = cn.concept_id
        join location l on l.uuid=${visit_location_uuid} and v.location_id = l.location_id
        join visit_attribute pay_attr on pay_attr.visit_id = v.visit_id and pay_attr.voided = 0
        join visit_attribute_type pay_vat on pay_vat.visit_attribute_type_id = pay_attr.attribute_type_id
             and pay_vat.name = "Admission Payment Status"
        where v.date_stopped is null
          and cn.name = ''Admit Patient''
          and pay_attr.value_reference = ''APPROVED''
          and v.visit_id not in (select visit_id
            from encounter ie join encounter_type iet
            on iet.encounter_type_id = ie.encounter_type
            where iet.name = ''ADMISSION'')'
WHERE property = 'emrapi.sqlSearch.patientsToAdmit';

-- Fix alias on first column to match Bahmni emrapi.sqlSearch.patientsToAdmit ("as name")
UPDATE global_property
SET property_value = REPLACE(
    property_value,
    'select distinct concat(pn.given_name,'' '', ifnull(pn.family_name,'''')),',
    'select distinct concat(pn.given_name,'' '', ifnull(pn.family_name,'''')) as name,'
)
WHERE property = 'emrapi.sqlSearch.patientsToAdmit';

-- 3. Gate Bed Management "To Discharge" tab: block bed release until Admission Payment Status = 'DISCHARGE_CLEARED'
UPDATE global_property
SET property_value = 'SELECT DISTINCT
          concat(pn.given_name, '' '', ifnull(pn.family_name,'''')) AS name,
          pi.identifier AS identifier,
          concat("", p.uuid) AS uuid,
          concat("", v.uuid) AS activeVisitUuid,
          IF(va.value_reference = "Admitted", "true", "false") as hasBeenAdmitted
        FROM visit v
        INNER JOIN person_name pn ON v.patient_id = pn.person_id and pn.voided is FALSE
        INNER JOIN patient_identifier pi ON v.patient_id = pi.patient_id and pi.voided is FALSE
        INNER JOIN patient_identifier_type pit on pi.identifier_type = pit.patient_identifier_type_id
        INNER JOIN global_property gp on gp.property="bahmni.primaryIdentifierType" and gp.property_value=pit.uuid
        INNER JOIN person p ON v.patient_id = p.person_id
        Inner Join (SELECT DISTINCT v.visit_id
          FROM encounter en
          INNER JOIN visit v ON v.visit_id = en.visit_id AND en.encounter_type =
            (SELECT encounter_type_id
              FROM encounter_type
            WHERE name = "ADMISSION")) v1 on v1.visit_id = v.visit_id
        INNER JOIN encounter e ON v.visit_id = e.visit_id
        INNER JOIN obs o ON e.encounter_id = o.encounter_id
        INNER JOIN concept_name cn ON o.value_coded = cn.concept_id AND cn.concept_name_type = "FULLY_SPECIFIED" AND cn.voided is FALSE
        JOIN location l on l.uuid=${visit_location_uuid} and v.location_id = l.location_id
        left outer join visit_attribute va on va.visit_id = v.visit_id and va.attribute_type_id =
          (select visit_attribute_type_id from visit_attribute_type where name="Admission Status")
        INNER JOIN visit_attribute pay_attr on pay_attr.visit_id = v.visit_id and pay_attr.voided = 0
        INNER JOIN visit_attribute_type pay_vat on pay_vat.visit_attribute_type_id = pay_attr.attribute_type_id
             and pay_vat.name = "Admission Payment Status"
        LEFT OUTER JOIN encounter e1 ON e1.visit_id = v.visit_id AND e1.encounter_type = (
          SELECT encounter_type_id
            FROM encounter_type
          WHERE name = "DISCHARGE") AND e1.voided is FALSE
        WHERE v.date_stopped IS NULL
          AND v.voided = 0
          AND o.voided = 0
          AND cn.name = "Discharge Patient"
          AND pay_attr.value_reference = "DISCHARGE_CLEARED"
          AND e1.encounter_id IS NULL'
WHERE property = 'emrapi.sqlSearch.patientsToDischarge';
