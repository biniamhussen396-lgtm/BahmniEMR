-- Show all clinician-discharged patients on the Bed Management "To Discharge" tab
-- regardless of Admission Payment Status (so the Bed Management officer can confirm
-- remaining fee and discharge) and even if the visit was stopped while a bed remains assigned.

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
        INNER JOIN (SELECT DISTINCT en.visit_id
          FROM encounter en
          WHERE en.voided = 0
            AND en.encounter_type = (SELECT encounter_type_id FROM encounter_type WHERE name = "ADMISSION")
        ) v1 ON v1.visit_id = v.visit_id
        INNER JOIN encounter e ON v.visit_id = e.visit_id AND e.voided = 0
        INNER JOIN obs o ON e.encounter_id = o.encounter_id AND o.voided = 0
        INNER JOIN concept_name cn ON o.value_coded = cn.concept_id AND cn.concept_name_type = "FULLY_SPECIFIED" AND cn.voided is FALSE
        JOIN location sel_loc on sel_loc.uuid = ${location_uuid}
        LEFT OUTER JOIN visit_attribute va ON va.visit_id = v.visit_id AND va.voided = 0 AND va.attribute_type_id = (
          SELECT visit_attribute_type_id FROM visit_attribute_type WHERE name = "Admission Status"
        )
        LEFT OUTER JOIN encounter e1 ON e1.visit_id = v.visit_id AND e1.encounter_type = (
          SELECT encounter_type_id FROM encounter_type WHERE name = "DISCHARGE"
        ) AND e1.voided is FALSE
        WHERE v.voided = 0
          AND (v.date_stopped IS NULL OR EXISTS (
            SELECT 1 FROM bed_patient_assignment_map bpam
            INNER JOIN encounter be ON bpam.encounter_id = be.encounter_id
            WHERE be.visit_id = v.visit_id AND bpam.date_stopped IS NULL AND bpam.voided = 0
          ))
          AND cn.name = "Discharge Patient"
          AND (exists (select 1 from location_tag_map ltm join location_tag lt on ltm.location_tag_id = lt.location_tag_id where ltm.location_id = sel_loc.location_id and lt.name = ''Liaison Schedule Location'' and lt.retired = 0) or v.location_id = sel_loc.location_id)
          AND e1.encounter_id IS NULL'
WHERE property = 'emrapi.sqlSearch.patientsToDischarge';
