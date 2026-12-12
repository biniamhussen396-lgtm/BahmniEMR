-- 2026-12-12  Who may use the legacy OpenMRS web UI (/openmrs/...) at BMH.
-- Applied on the server through the OpenMRS REST API (so the role cache is updated); this SQL is the
-- same change for a fresh/local database. After running it directly in MySQL, restart OpenMRS or wait
-- for users to log in again. Safe to re-run.
--   * System Developer holds every privilege.
--   * Manage Privileges and Assign System Developer Role: System Developer only.
--   * View Administration Functions (opens the legacy admin pages): System Developer and SuperAdmin only.
--   * SuperAdmin keeps every other privilege it has. Its view of the legacy admin page is limited to
--     Users + Bed Management by config/openmrs/apps/legacyAdminGuard/guard.js (added by the proxy).

INSERT IGNORE INTO role_privilege (role, privilege) SELECT 'System Developer', privilege FROM privilege;

DELETE FROM role_privilege
 WHERE privilege IN ('Manage Privileges', 'Assign System Developer Role') AND role <> 'System Developer';

DELETE FROM role_privilege
 WHERE privilege = 'View Administration Functions' AND role NOT IN ('System Developer', 'SuperAdmin');

INSERT IGNORE INTO role_privilege (role, privilege)
SELECT 'SuperAdmin', 'View Administration Functions' FROM role WHERE role = 'SuperAdmin';

SELECT privilege, GROUP_CONCAT(role ORDER BY role SEPARATOR ', ') AS roles
  FROM role_privilege
 WHERE privilege IN ('View Administration Functions', 'Manage Privileges', 'Assign System Developer Role')
 GROUP BY privilege;
