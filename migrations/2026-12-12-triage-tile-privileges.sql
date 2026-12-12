-- 2026-12-12  Triage tile (app:homeTriage): give roles that have it the system privileges triage needs
-- (taken from the Bahmni "Triage" role). Read-only roles and System Developer are left alone. Safe to re-run.
-- The Registration app also opens for app:homeTriage on triage pages (apps/ui/app/registration/initialization.js).
CREATE TEMPORARY TABLE zz_triage_needs (privilege VARCHAR(255) PRIMARY KEY);
INSERT INTO zz_triage_needs (privilege) VALUES
  ('Add Encounters'),
  ('Add Observations'),
  ('Add Patients'),
  ('Add People'),
  ('Add Visits'),
  ('Edit Encounters'),
  ('Edit Observations'),
  ('Edit Patients'),
  ('Edit People'),
  ('Edit Users'),
  ('Get Concepts'),
  ('Get Encounters'),
  ('Get Global Properties'),
  ('Get Identifier Types'),
  ('Get Locations'),
  ('Get Observations'),
  ('Get Patients'),
  ('Get People'),
  ('Get Person Attribute Types'),
  ('Get Privileges'),
  ('Get Providers'),
  ('Get Relationship Types'),
  ('Get Roles'),
  ('Get Users'),
  ('Get Visit Types'),
  ('Get Visits'),
  ('View Encounters'),
  ('View Locations'),
  ('View Navigation Menu'),
  ('View Observations'),
  ('View Patients'),
  ('View RESTWS'),
  ('View Visits');
INSERT IGNORE INTO role_privilege (role, privilege)
SELECT rp.role, n.privilege
  FROM role_privilege rp
  JOIN zz_triage_needs n
  JOIN privilege p ON p.privilege = n.privilege
 WHERE rp.privilege = 'app:homeTriage'
   AND rp.role <> 'System Developer'
   AND LOWER(rp.role) NOT LIKE '%read%only%'
   AND LOWER(rp.role) NOT LIKE '%readonly%';
DROP TEMPORARY TABLE zz_triage_needs;
