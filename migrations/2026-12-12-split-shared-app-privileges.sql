-- 2026-12-12  One privilege per Home tile and per Admin page (no more shared app:registration / app:admin).
-- Tiles now use: Triage -> app:homeTriage, Bed Management -> app:homeBedManagement,
-- Atomfeed Console -> app:atomfeed-console, EMR eAPTs -> app:eapts, each Admin page -> app:admin:<page>.
-- (app:triage / app:bedManagement were not reused: Authenticated and ~55 roles already hold them.)
-- Every role that held the old shared privilege gets the new one, so nobody loses a tile. Safe to re-run.
-- The extension.json changes are in config/openmrs/apps/home and config/openmrs/apps/admin.

INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:homeTriage', 'Bahmni Home: Triage tile (Registration > triage patient)', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:homeTriage' FROM role_privilege WHERE privilege = 'app:registration';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:homeBedManagement', 'Bahmni Home: Bed Management tile (bed allocation and ward layout)', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:homeBedManagement' FROM role_privilege WHERE privilege = 'app:registration';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:atomfeed-console', 'Bahmni Home: Atomfeed Console tile', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:atomfeed-console' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:eapts', 'Bahmni Home: EMR eAPTs tile', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:eapts' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:csvUpload', 'Bahmni Admin: Access CSV Upload', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:csvUpload' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:csvExport', 'Bahmni Admin: Access CSV Export', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:csvExport' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:auditLog', 'Bahmni Admin: Access Audit Log', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:auditLog' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:orderSet', 'Bahmni Admin: Access Order Set', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:orderSet' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:beds', 'Bahmni Admin: Access Beds', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:beds' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:backupRestore', 'Bahmni Admin: Access Backup & Restore', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:backupRestore' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:branding', 'Bahmni Admin: Access Branding', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:branding' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:paymentConfig', 'Bahmni Admin: Access Payment & Address Lists', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:paymentConfig' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:erTriageConfig', 'Bahmni Admin: Access ER Triage Config', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:erTriageConfig' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:locationVisitMapping', 'Bahmni Admin: Access Location & Visit Mapping', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:locationVisitMapping' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:dashboardConfig', 'Bahmni Admin: Access Dashboard & Forms', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:dashboardConfig' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:obsFormManager', 'Bahmni Admin: Access Observation Form Builder', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:obsFormManager' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:drugManagement', 'Bahmni Admin: Access Drug & Supply Management', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:drugManagement' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:diagnosisManagement', 'Bahmni Admin: Access Diagnosis & ICD-11 Management', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:diagnosisManagement' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:mainDiagnosisConfig', 'Bahmni Admin: Access Main Diagnosis Settings', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:mainDiagnosisConfig' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:medicationConfig', 'Bahmni Admin: Access Medication Dropdown Management', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:medicationConfig' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:roleAppManager', 'Bahmni Admin: Access Home Apps & Role Permissions', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:roleAppManager' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:orderablesManager', 'Bahmni Admin: Access Orderables Manager', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:orderablesManager' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:reportManager', 'Bahmni Admin: Access Report Designer & Manager', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:reportManager' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:labSyncManager', 'Bahmni Admin: Access Lab Sync & Mapping', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:labSyncManager' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:odooSyncManager', 'Bahmni Admin: Access Odoo Sync & Orders', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:odooSyncManager' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:autoCloseVisits', 'Bahmni Admin: Access Auto-Close Triaged Visits', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:autoCloseVisits' FROM role_privilege WHERE privilege = 'app:admin';
INSERT IGNORE INTO privilege (privilege, description, uuid) VALUES ('app:admin:daguManager', 'Bahmni Admin: Access DAGU Inventory Fix', UUID());
INSERT IGNORE INTO role_privilege (role, privilege) SELECT role, 'app:admin:daguManager' FROM role_privilege WHERE privilege = 'app:admin';
