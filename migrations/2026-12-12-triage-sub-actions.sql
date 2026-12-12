-- BMH 2026-12-12: Central Triage / Emergency Triage buttons on the Triage page get their own privileges
-- (sub-actions of app:homeTriage, managed in Admin > Home Apps & Role Permissions).
-- Every role that holds app:homeTriage directly, and System Developer, gets both. Idempotent.
INSERT INTO privilege (privilege, description, uuid)
SELECT 'app:homeTriage:centralTriage', 'Triage page: Central Triage button (#/crSearch, new central triage patient)', UUID()
WHERE NOT EXISTS (SELECT 1 FROM privilege WHERE privilege = 'app:homeTriage:centralTriage');
INSERT INTO privilege (privilege, description, uuid)
SELECT 'app:homeTriage:emergencyTriage', 'Triage page: Emergency Triage button (#/erSearch, new ER triage patient)', UUID()
WHERE NOT EXISTS (SELECT 1 FROM privilege WHERE privilege = 'app:homeTriage:emergencyTriage');
INSERT IGNORE INTO role_privilege (role, privilege)
SELECT r.role, p.privilege
FROM role r JOIN privilege p ON p.privilege IN ('app:homeTriage:centralTriage', 'app:homeTriage:emergencyTriage')
WHERE r.role = 'System Developer'
   OR EXISTS (SELECT 1 FROM role_privilege rp WHERE rp.role = r.role AND rp.privilege = 'app:homeTriage');
