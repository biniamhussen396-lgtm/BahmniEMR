-- 2026-12-12  Own privileges for the admin pages built for BMH, following the existing app:admin:<page> pattern
-- (app:admin:analyzerManager, app:admin:pacsManager, ...). Safe to re-run.
--   app:admin:admissionStatus  -> Admin > Admission & Visit Status
--   app:admin:daguMappings     -> Admin > Dagu Mappings (eAPTs)
-- Granted to the same roles that hold the other app:admin:* privileges. Give them to more roles from
-- Admin > Home Apps & Role Permissions or OpenMRS > Manage Roles. Users also need app:admin to open the Admin app.

INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES
  ('app:admin:admissionStatus', 'Bahmni Admin: Access Admission & Visit Status (view and fix admitted patients'' visits and beds)', UUID()),
  ('app:admin:daguMappings', 'Bahmni Admin: Access Dagu Mappings (OpenMRS to Dagu mappings in eAPTs)', UUID());

INSERT IGNORE INTO role_privilege (role, privilege)
SELECT r.role, p.privilege
  FROM role r
  JOIN privilege p ON p.privilege IN ('app:admin:admissionStatus', 'app:admin:daguMappings')
 WHERE r.role IN ('SuperAdmin', 'System Developer', 'Privilege Level: Full', 'Privilege Level: High');

SELECT privilege, GROUP_CONCAT(role ORDER BY role) AS roles
  FROM role_privilege WHERE privilege IN ('app:admin:admissionStatus', 'app:admin:daguMappings') GROUP BY privilege;
