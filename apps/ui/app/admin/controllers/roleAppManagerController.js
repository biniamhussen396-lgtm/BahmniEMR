'use strict';

/*
 * Home Apps & Role Permissions (Bahmni Admin)  v2
 *
 * Lists every app the system knows about, read live from:
 *   - Home dashboard tiles   /bahmni_config/openmrs/apps/home/extension.json   (requiredPrivilege per tile)
 *   - Admin pages            /bahmni_config/openmrs/apps/admin/extension.json
 *   - Privileges             /openmrs/ws/rest/v1/privilege   (app:<x>:<action> = sub-action of app:<x>)
 * and lets an admin decide, per role, which apps and sub-actions it gets.
 *
 * Reads and saves through the OpenMRS REST API as the signed-in user (role and privilege resources),
 * so every change is checked and audited by OpenMRS. Nothing is written by a background service.
 */
angular.module('admin')
    .controller('RoleAppManagerController', ['$scope', '$http', '$q', '$window', '$timeout',
        function ($scope, $http, $q, $window, $timeout) {
            var REST = '/openmrs/ws/rest/v1';
            var CONFIG = '/bahmni_config/openmrs/apps';
            var SUPER_ROLES = ['System Developer'];                 // OpenMRS treats these as "all privileges"
            var WIDE_ROLES = ['Privilege Level: Full', 'Privilege Level: High'];

            // Friendly names for Bahmni translation keys used in home/extension.json
            var LABELS = {
                MODULE_LABEL_REGISTRATION_KEY: 'Registration', MODULE_LABEL_PROGRAMS_KEY: 'Programs',
                MODULE_LABEL_CLINICAL_KEY: 'Clinical', MODULE_LABEL_INPATIENT_KEY: 'InPatient (ADT)',
                MODULE_LABEL_RADIOLOGY_UPLOAD_KEY: 'Radiology Upload', MODULE_LABEL_PATIENT_DOCUMENTS_KEY: 'Patient Documents',
                MODULE_LABEL_ADMIN_KEY: 'Admin', MODULE_LABEL_ORDERS_KEY: 'Orders', MODULE_LABEL_REPORTS_KEY: 'Reports',
                MODULE_EXAM_ROOM_KEY: 'Assign Exam Room', MODULE_MEDICO_LEGAL_KEY: 'Medico-Legal',
                MODULE_LABEL_IMPLEMENTER_INTERFACE_KEY: 'Implementer Interface', MODULE_LABEL_ATOMFEED_CONSOLE_KEY: 'Atomfeed Console',
                MODULE_LABEL_APPOINTMENT_SCHEDULING_KEY: 'Appointment Scheduling'
            };
            // Category and description per app privilege (falls back to "Other")
            var META = {
                'app:clinical': ['Core Clinical', 'Doctor consultation, diagnosis, treatment, history and active visits'],
                'app:clinical-2': ['Core Clinical', 'Patient programs'],
                'app:adt': ['InPatient', 'Admission, transfer and discharge (ADT)'],
                'app:bedManagement': ['InPatient', 'Bed allocation and ward layout'],
                'app:InPatient': ['InPatient', 'InPatient dashboard'],
                'app:registration': ['Front Desk', 'Patient registration and search'],
                'app:homeTriage': ['Emergency', 'Triage tile on Home (triage patient in Registration)'],
                'app:homeBedManagement': ['InPatient', 'Bed Management tile on Home (bed allocation and ward layout)'],
                'app:eapts': ['Pharmacy', 'EMR eAPTs: Dagu pharmacy integration dashboard'],
                'app:register': ['Front Desk', 'Registers and log books'],
                'app:appointments': ['Patient Scheduling', 'Appointments calendar, slots and provider schedules'],
                'app:liaison': ['Patient Scheduling', 'Liaison department appointments'],
                'app:assignExamRoom': ['Front Desk', 'Assign patients to examination rooms'],
                'app:triage': ['Emergency', 'Triage'],
                'app:emergency': ['Emergency', 'Emergency department'],
                'app:orders': ['Diagnostic Services', 'Lab, radiology and procedure order fulfilment'],
                'app:radiologyOrders': ['Diagnostic Services', 'Radiology orders'],
                'app:pathologyOrders': ['Diagnostic Services', 'Pathology orders'],
                'app:procedureOrders': ['Diagnostic Services', 'Procedure orders'],
                'app:ophthaOrders': ['Diagnostic Services', 'Ophthalmology orders'],
                'app:lab-lite': ['Diagnostic Services', 'Lab lite'],
                'app:radiology-upload': ['Documents', 'Upload radiology images'],
                'app:patient-documents': ['Documents', 'Upload patient documents'],
                'app:document-upload': ['Documents', 'Document upload'],
                'app:documents': ['Documents', 'Documents'],
                'app:prescription': ['Pharmacy', 'Prescriptions'],
                'app:dispensingRegister': ['Pharmacy', 'Dispensing register book'],
                'app:ot': ['Surgical', 'Operation theatre scheduling'],
                'app:medicoLegal': ['Specialized', 'Medico-legal cases'],
                'app:clinicalReference': ['Specialized', 'Clinical reference'],
                'app:reports': ['Analytics', 'Reports'],
                'app:hmis': ['Analytics', 'HMIS reports'],
                'app:admin': ['Administration', 'Opens the Bahmni Admin app; each Admin page also needs its own app:admin:<page> privilege'],
                'app:implementer-interface': ['Administration', 'Form builder / implementer interface'],
                'app:atomfeed-console': ['Administration', 'Atomfeed console']
            };
            $scope.categoryOrder = ['Core Clinical', 'InPatient', 'Front Desk', 'Patient Scheduling', 'Emergency',
                'Diagnostic Services', 'Pharmacy', 'Documents', 'Surgical', 'Specialized', 'Analytics', 'Administration', 'Other'];

            $scope.loading = true;
            $scope.saving = false;
            $scope.error = '';
            $scope.banner = null;
                        $scope.ui = {tab: 'apps', roleSearch: '', appSearch: '', category: '', privSearch: '', privFilter: 'all', addInherit: '', copyFrom: '', expanded: {}, byAppSearch: ''};

            $scope.roles = [];
            $scope.privs = {};          // name -> {name, uuid, description}
            $scope.apps = [];           // app privileges with tiles and sub-actions
            $scope.adminPages = [];
            $scope.selected = null;     // role being edited
            $scope.draft = null;        // {privs: {name:true}, inherited: [names]}

            function errText(e) {
                var d = e && e.data;
                if (d && d.error && d.error.message) {
                    var m = d.error.message.replace(/\[.*$/, '');
                    var need = /must have the following privileges in order to assign them:\s*(.*)$/i.exec(m);
                    if (need) {
                        var list = need[1].split(/,\s*/).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
                        return 'your own login does not hold ' + list.length + ' of the privileges this role has (' + list.slice(0, 8).join(', ') +
                            (list.length > 8 ? ', ...' : '') + '). OpenMRS only lets you save a role if you hold all of its privileges. ' +
                            'If these were granted to you recently, log out and log in again; otherwise ask a System Developer to save this role.';
                    }
                    return m;
                }
                if (e && e.message) { return e.message; }
                return (e && e.status ? 'HTTP ' + e.status : 'request failed');
            }
            function flash(type, msg) {
                $scope.banner = {type: type, msg: msg};
                if (type === 'success') { $timeout(function () { if ($scope.banner && $scope.banner.msg === msg) { $scope.banner = null; } }, 7000); }
            }
            $scope.closeBanner = function () { $scope.banner = null; };

            // ---------- loading ----------
            function getAll(resource, rep) {
                var out = [];
                function page(start) {
                    return $http.get(REST + '/' + resource, {params: {v: rep, limit: 100, startIndex: start}}).then(function (r) {
                        var res = (r.data && r.data.results) || [];
                        out = out.concat(res);
                        var hasNext = ((r.data && r.data.links) || []).some(function (l) { return l.rel === 'next'; });
                        return hasNext && res.length ? page(start + res.length) : out;
                    });
                }
                return page(0);
            }
            // MySQL compares privilege names case-insensitively, JavaScript does not: always use the stored spelling.
            function canon(n) {
                return (n && $scope.privLower && $scope.privLower[String(n).toLowerCase()]) || n;
            }
            function setPrivs(list) {
                var privs = {}, lower = {};
                list.forEach(function (p) {
                    if (!p.retired) { privs[p.name] = {name: p.name, uuid: p.uuid, description: p.description || ''}; }
                    if (!lower[p.name.toLowerCase()] || !p.retired) { lower[p.name.toLowerCase()] = p.name; }
                });
                $scope.privs = privs;
                $scope.privLower = lower;
            }
            function getJson(url) {
                return $http.get(url, {params: {t: Date.now()}}).then(function (r) { return r.data || {}; }, function () { return {}; });
            }
            function label(ext) {
                var l = ext.label || ext.translationKey || ext.id || '';
                if (LABELS[l]) { return LABELS[l]; }
                if (/^[A-Z0-9_]+$/.test(l)) { return l.replace(/^MODULE_(LABEL_)?/, '').replace(/_KEY$/, '').toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
                return l;
            }
            function prettyAction(priv, parent) {
                var a = priv.substring(parent.length + 1);
                return a.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
            }

            function buildCatalog(home, admin) {
                var names = Object.keys($scope.privs);
                var byPriv = {};
                function app(p) {
                    if (!byPriv[p]) {
                        var m = META[p] || [];
                        byPriv[p] = {privilege: p, tiles: [], category: m[0] || 'Other', description: m[1] || (($scope.privs[p] || {}).description || ''),
                            icon: 'fa-th-large', exists: !!$scope.privs[p], subs: []};
                    }
                    return byPriv[p];
                }
                Object.keys(home || {}).forEach(function (k) {
                    var e = home[k];
                    if (!e || !e.requiredPrivilege) { return; }
                    var a = app(e.requiredPrivilege);
                    a.tiles.push({name: label(e), url: e.url});
                    if (a.icon === 'fa-th-large' && e.icon) { a.icon = /^fa/.test(e.icon) ? e.icon.replace(/^fa /, '') : 'fa-th-large'; }
                });
                // every top-level app:x privilege is an app, even without a Home tile
                names.forEach(function (n) { if (/^app:[^:]+$/.test(n)) { app(n); } });
                // sub-actions: app:x:y belongs to app:x
                names.forEach(function (n) {
                    var m = /^(app:[^:]+):(.+)$/.exec(n);
                    if (!m) { return; }
                    var parent = app(m[1]);
                    parent.subs.push({privilege: n, name: prettyAction(n, m[1]), description: ($scope.privs[n] || {}).description || ''});
                });
                // admin pages
                var pages = [];
                Object.keys(admin || {}).forEach(function (k) {
                    var e = admin[k];
                    if (!e) { return; }
                    pages.push({name: label(e), privilege: e.requiredPrivilege || 'app:admin', url: e.url, icon: e.icon || 'fa-cog', order: e.order || 99});
                });
                pages.sort(function (x, y) { return x.order - y.order; });
                var apps = Object.keys(byPriv).map(function (k) { return byPriv[k]; });
                apps.forEach(function (a) {
                    a.subs.sort(function (x, y) { return x.name.localeCompare(y.name); });
                    a.tileNames = a.tiles.map(function (t) { return t.name; }).join(', ');
                    a.title = a.tiles.length ? a.tiles[0].name : a.privilege.replace(/^app:/, '');
                    if (a.privilege === 'app:admin') { a.adminPages = pages; }
                });
                apps.sort(function (x, y) {
                    var cx = $scope.categoryOrder.indexOf(x.category), cy = $scope.categoryOrder.indexOf(y.category);
                    return (cx - cy) || (y.tiles.length > 0) - (x.tiles.length > 0) || x.title.localeCompare(y.title);
                });
                $scope.apps = apps;
                $scope.adminPages = pages;
                $scope.categories = $scope.categoryOrder.filter(function (c) { return apps.some(function (a) { return a.category === c; }); });
            }

            $scope.load = function (keepRole) {
                $scope.loading = true;
                $scope.error = '';
                return $q.all([
                    getAll('privilege', 'custom:(uuid,name,description,retired)'),
                    getAll('role', 'custom:(uuid,name,description,retired,privileges:(name),inheritedRoles:(name))'),
                    getJson(CONFIG + '/home/extension.json'),
                    getJson(CONFIG + '/admin/extension.json'),
                    $http.get(REST + '/session').then(function (r) { return r.data || {}; }, function () { return {}; }),
                    getJson(CONFIG + '/admin/appPrivilegeRequirements.json')
                ]).then(function (res) {
                    $scope.requirements = res[5] || {};
                    var me = (res[4] && res[4].user) || {};
                    // Only System Developers see or hand out the System Developer role (policy 2026-12-12)
                    $scope.meIsSD = (me.roles || []).some(function (x) { return (x.name || x.display) === 'System Developer'; });
                    setPrivs(res[0]);
                    $scope.roleUuid = {};
                    res[1].forEach(function (r) { $scope.roleUuid[r.name] = r.uuid; });
                    $scope.roles = res[1].filter(function (r) { return !r.retired && ($scope.meIsSD || r.name !== 'System Developer'); }).map(function (r) {
                        var d = {};
                        (r.privileges || []).forEach(function (p) { d[canon(p.name)] = true; });
                        return {name: r.name, uuid: r.uuid, description: r.description || '', direct: d,
                            inherited: (r.inheritedRoles || []).map(function (x) { return x.name; })};
                    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
                    $scope.roleByName = {};
                    $scope.roles.forEach(function (r) { $scope.roleByName[r.name] = r; });
                    buildCatalog(res[2], res[3]);
                    var holders = {};
                    $scope.roles.forEach(function (r) {
                        var eff = effective(r.name);
                        r.superUser = isSuper(r.name);
                        r.appCount = countApps(eff);
                        if (!r.superUser) { Object.keys(eff).forEach(function (p) { (holders[p] = holders[p] || []).push(r.name); }); }
                    });
                    $scope.holders = holders;
                    buildByApp();
                    var want = keepRole && $scope.roleByName[keepRole] ||
                        $scope.roleByName.Doctor || $scope.roles.filter(function (r) { return !isSuper(r.name); })[0] || $scope.roles[0];
                    if (want) { select(want); }
                }, function (e) {
                    $scope.error = 'Could not load roles and privileges: ' + errText(e) +
                        '. You need the OpenMRS privileges "Get Roles" and "Get Privileges" (and "Manage Roles" to save).';
                }).finally(function () { $scope.loading = false; });
            };

            // ---------- effective privileges ----------
            // returns {privName: 'direct' | '<role it comes from>'}
            function effective(roleName, draft) {
                var out = {}, seen = {};
                function walk(name, via) {
                    if (seen[name]) { return; }
                    seen[name] = true;
                    var r = $scope.roleByName[name];
                    if (!r) { return; }
                    var direct = (draft && name === roleName) ? draft.privs : r.direct;
                    Object.keys(direct).forEach(function (p) { if (direct[p] && !out[p]) { out[p] = via || 'direct'; } });
                    var inh = (draft && name === roleName) ? draft.inherited : r.inherited;
                    inh.forEach(function (c) { walk(c, via || c); });
                }
                walk(roleName, null);
                return out;
            }
            function isSuper(roleName, draft) {
                if (SUPER_ROLES.indexOf(roleName) >= 0) { return true; }
                var seen = {};
                function walk(n) {
                    if (seen[n]) { return false; }
                    seen[n] = true;
                    if (SUPER_ROLES.indexOf(n) >= 0) { return true; }
                    var r = $scope.roleByName[n];
                    var inh = (draft && n === roleName) ? draft.inherited : (r ? r.inherited : []);
                    return inh.some(walk);
                }
                return walk(roleName);
            }
            function countApps(eff) {
                return $scope.apps.filter(function (a) { return eff[a.privilege]; }).length;
            }

            // ---------- selecting / editing a role ----------
            function select(role) {
                $scope.selected = role;
                $scope.draft = {privs: angular.copy(role.direct), inherited: role.inherited.slice()};
                $scope.ui.addInherit = '';
                $scope.ui.copyFrom = '';
                recompute();
            }
            $scope.selectRole = function (role) {
                if ($scope.selected === role) { return; }
                if ($scope.changes().total && !$window.confirm('You have unsaved changes for ' + $scope.selected.name + '. Discard them?')) { return; }
                select(role);
            };
            function recompute() {
                if (!$scope.selected) { return; }
                $scope.eff = effective($scope.selected.name, $scope.draft);
                $scope.superUser = isSuper($scope.selected.name, $scope.draft);
                $scope.wideRoles = $scope.draft.inherited.filter(function (r) { return WIDE_ROLES.indexOf(r) >= 0; });
            }
            $scope.has = function (p) { return $scope.superUser || !!$scope.eff[p]; };
            $scope.source = function (p) {
                if ($scope.draft.privs[p]) { return 'direct'; }
                if ($scope.eff[p]) { return $scope.eff[p]; }
                return $scope.superUser ? 'System Developer' : '';
            };
            $scope.isInheritedOnly = function (p) { var s = $scope.source(p); return s && s !== 'direct'; };

            $scope.toggle = function (p, on) {
                if (on === undefined) { on = !$scope.draft.privs[p]; }
                if (on) { $scope.draft.privs[p] = true; } else { delete $scope.draft.privs[p]; }
                recompute();
            };
            // ---- system privileges an app needs (config/openmrs/apps/admin/appPrivilegeRequirements.json) ----
            $scope.needs = function (a) {
                var r = $scope.requirements && $scope.requirements[a.privilege || a];
                if (!r || !r.privileges) { return []; }
                return r.privileges.map(canon).filter(function (p, i, a) { return $scope.privs[p] && a.indexOf(p) === i; });
            };
            $scope.missingNeeds = function (a) {
                return $scope.needs(a).filter(function (p) { return !$scope.has(p); });
            };
            $scope.addNeeds = function (a, quiet) {
                var miss = $scope.missingNeeds(a);
                if (!miss.length) { return; }
                if (!quiet && !$window.confirm((a.title || a.name || a.privilege) + ' needs these system privileges, which ' + $scope.selected.name +
                        ' does not have yet:\n\n' + miss.join(', ') + '\n\nAdd them? (Nothing is saved until you click Save.)')) { return; }
                miss.forEach(function (p) { $scope.draft.privs[p] = true; });
                recompute();
            };
            $scope.toggleApp = function (a) {
                var on = !$scope.draft.privs[a.privilege];
                $scope.toggle(a.privilege, on);
                if (on && $scope.missingNeeds(a).length) { $scope.addNeeds(a); }
                if (!on && a.subs.length) {
                    var anySub = a.subs.some(function (s) { return $scope.draft.privs[s.privilege]; });
                    if (anySub && $window.confirm('Also remove the ' + a.subs.length + ' sub-action privilege(s) of ' + a.title + ' from this role?')) {
                        a.subs.forEach(function (s) { delete $scope.draft.privs[s.privilege]; });
                        recompute();
                    }
                }
            };
            $scope.toggleSub = function (a, s) {
                var on = !$scope.draft.privs[s.privilege];
                $scope.toggle(s.privilege, on);
                if (!on) { return; }
                if (!$scope.has(a.privilege) && $window.confirm(s.name + ' only works when ' + (a.title || a.privilege) + ' is allowed. Switch it on too?')) {
                    $scope.toggle(a.privilege, true);
                }
                if ($scope.missingNeeds(s).length) { $scope.addNeeds(s); }
            };
            $scope.setAllSubs = function (a, on) {
                a.subs.forEach(function (s) {
                    if (on) { $scope.draft.privs[s.privilege] = true; $scope.missingNeeds(s).forEach(function (p) { $scope.draft.privs[p] = true; }); } else { delete $scope.draft.privs[s.privilege]; }
                });
                recompute();
            };
            $scope.subCount = function (a) { return a.subs.filter(function (s) { return $scope.has(s.privilege); }).length; };
            $scope.toggleExpand = function (a) { $scope.ui.expanded[a.privilege] = !$scope.ui.expanded[a.privilege]; };

            // inherited roles
            $scope.removeInherited = function (name) {
                $scope.draft.inherited = $scope.draft.inherited.filter(function (r) { return r !== name; });
                recompute();
            };
            $scope.addInherited = function () {
                var n = $scope.ui.addInherit;
                if (n && $scope.draft.inherited.indexOf(n) < 0 && n !== $scope.selected.name) { $scope.draft.inherited.push(n); }
                $scope.ui.addInherit = '';
                recompute();
            };
            $scope.inheritOptions = function () {
                if (!$scope.selected) { return []; }
                return $scope.roles.filter(function (r) {
                    return r.name !== $scope.selected.name && $scope.draft.inherited.indexOf(r.name) < 0 && ($scope.meIsSD || r.name !== 'System Developer');
                });
            };

            // presets / bulk
            function setApps(list) {
                $scope.apps.forEach(function (a) { delete $scope.draft.privs[a.privilege]; });
                list.map(canon).forEach(function (p) { if ($scope.privs[p] || $scope.apps.some(function (a) { return a.privilege === p; })) { $scope.draft.privs[p] = true; } });
                recompute();
            }
            $scope.presets = [
                {name: 'Doctor', apps: ['app:clinical', 'app:appointments', 'app:adt']},
                {name: 'Nurse', apps: ['app:clinical', 'app:adt', 'app:registration']},
                {name: 'Front desk', apps: ['app:registration', 'app:register', 'app:appointments']},
                {name: 'Lab / Radiology', apps: ['app:orders', 'app:radiology-upload', 'app:patient-documents']},
                {name: 'Pharmacy', apps: ['app:prescription', 'app:dispensingRegister']}
            ];
            $scope.applyPreset = function (pr) {
                if (!$window.confirm('Replace the apps of ' + $scope.selected.name + ' with the "' + pr.name + '" set (' +
                        pr.apps.join(', ') + ')? Sub-actions are not changed. Nothing is saved until you click Save.')) { return; }
                setApps(pr.apps);
            };
            $scope.copyFromRole = function () {
                var src = $scope.roleByName[$scope.ui.copyFrom];
                if (!src) { return; }
                if (!$window.confirm('Copy all app and sub-action access (app:* privileges) from "' + src.name + '" to "' + $scope.selected.name + '"? Other privileges are kept.')) { $scope.ui.copyFrom = ''; return; }
                Object.keys($scope.draft.privs).forEach(function (p) { if (/^app:/.test(p)) { delete $scope.draft.privs[p]; } });
                Object.keys(src.direct).forEach(function (p) { if (/^app:/.test(p)) { $scope.draft.privs[p] = true; } });
                $scope.ui.copyFrom = '';
                recompute();
            };
            $scope.clearApps = function () {
                if (!$window.confirm('Remove every app and sub-action privilege (app:*) from ' + $scope.selected.name + '? Other privileges are kept.')) { return; }
                Object.keys($scope.draft.privs).forEach(function (p) { if (/^app:/.test(p)) { delete $scope.draft.privs[p]; } });
                recompute();
            };

            // ---------- filters ----------
            $scope.appMatches = function (a) {
                if ($scope.ui.category && a.category !== $scope.ui.category) { return false; }
                var t = ($scope.ui.appSearch || '').toLowerCase();
                if (!t) { return true; }
                return [a.title, a.privilege, a.tileNames, a.description].concat(a.subs.map(function (s) { return s.name + ' ' + s.privilege; }))
                    .join(' ').toLowerCase().indexOf(t) >= 0;
            };
            $scope.appsIn = function (cat) { return $scope.apps.filter(function (a) { return a.category === cat && $scope.appMatches(a); }); };
            $scope.roleMatches = function (r) {
                var t = ($scope.ui.roleSearch || '').toLowerCase();
                return !t || (r.name + ' ' + r.description).toLowerCase().indexOf(t) >= 0;
            };
            $scope.privList = function () {
                var t = ($scope.ui.privSearch || '').toLowerCase();
                var f = $scope.ui.privFilter;
                return Object.keys($scope.privs).sort().filter(function (n) {
                    if (t && (n + ' ' + $scope.privs[n].description).toLowerCase().indexOf(t) < 0) { return false; }
                    if (f === 'granted' && !$scope.has(n)) { return false; }
                    if (f === 'notGranted' && $scope.has(n)) { return false; }
                    if (f === 'app' && !/^app:/.test(n)) { return false; }
                    if (f === 'api' && /^app:/.test(n)) { return false; }
                    return true;
                }).map(function (n) { return $scope.privs[n]; });
            };
            function buildByApp() {
                var out = [];
                $scope.apps.forEach(function (a) {
                    out.push({level: 0, privilege: a.privilege, name: a.title, tiles: a.tileNames});
                    a.subs.forEach(function (sb) { out.push({level: 1, privilege: sb.privilege, name: sb.name}); });
                });
                $scope.byAppRows = out;
            }
            $scope.byAppMatches = function (x) {
                var t = ($scope.ui.byAppSearch || '').toLowerCase();
                return !t || (x.name + ' ' + x.privilege + ' ' + (x.tiles || '')).toLowerCase().indexOf(t) >= 0;
            };
            $scope.adminPageAllowed = function (pg) { return $scope.has('app:admin') && $scope.has(pg.privilege); };

            // ---------- changes & save ----------
            $scope.changes = function () {
                if (!$scope.selected || !$scope.draft) { return {added: [], removed: [], inhAdded: [], inhRemoved: [], total: 0}; }
                var o = $scope.selected.direct, d = $scope.draft.privs;
                var added = Object.keys(d).filter(function (p) { return d[p] && !o[p]; }).sort();
                var removed = Object.keys(o).filter(function (p) { return o[p] && !d[p]; }).sort();
                var inhAdded = $scope.draft.inherited.filter(function (r) { return $scope.selected.inherited.indexOf(r) < 0; });
                var inhRemoved = $scope.selected.inherited.filter(function (r) { return $scope.draft.inherited.indexOf(r) < 0; });
                return {added: added, removed: removed, inhAdded: inhAdded, inhRemoved: inhRemoved,
                    total: added.length + removed.length + inhAdded.length + inhRemoved.length};
            };
            $scope.discard = function () { select($scope.selected); };

            // Creates only privileges that do not exist in any spelling, then reloads the list so every
            // uuid sent to OpenMRS is one it really stored (a uuid it does not know becomes null -> HTTP 500).
            function ensurePrivileges(names) {
                var missing = names.filter(function (n) { return !$scope.privLower[n.toLowerCase()]; });
                if (!missing.length) { return $q.when(); }
                return missing.reduce(function (chain, n) {
                    return chain.then(function () {
                        return $http.post(REST + '/privilege', {name: n, description: 'Bahmni app access: ' + n});
                    });
                }, $q.when()).then(function () {
                    return getAll('privilege', 'custom:(uuid,name,description,retired)');
                }).then(setPrivs);
            }

            $scope.save = function () {
                var c = $scope.changes();
                if (!c.total || $scope.saving) { return; }
                var lines = [];
                if (c.added.length) { lines.push('Grant: ' + c.added.join(', ')); }
                if (c.removed.length) { lines.push('Remove: ' + c.removed.join(', ')); }
                if (c.inhAdded.length) { lines.push('Inherit from: ' + c.inhAdded.join(', ')); }
                if (c.inhRemoved.length) { lines.push('Stop inheriting: ' + c.inhRemoved.join(', ')); }
                if (!$window.confirm('Save changes to role "' + $scope.selected.name + '"?\n\n' + lines.join('\n\n') +
                        '\n\nUsers with this role see the change the next time they log in.')) { return; }
                $scope.saving = true;
                var roleName = $scope.selected.name;
                var wanted = Object.keys($scope.draft.privs).filter(function (p) { return $scope.draft.privs[p]; });
                ensurePrivileges(wanted).then(function () {
                    var uuids = [], bad = [];
                    wanted.map(canon).forEach(function (n) {
                        var p = $scope.privs[n];
                        if (!p || !p.uuid) { bad.push(n); } else if (uuids.indexOf(p.uuid) < 0) { uuids.push(p.uuid); }
                    });
                    if (bad.length) { return $q.reject({message: 'these privileges do not exist or are retired: ' + bad.join(', ') + '. Untick them and save again.'}); }
                    var body = {
                        privileges: uuids,
                        inheritedRoles: $scope.draft.inherited.map(function (n) { return $scope.roleUuid[n]; }).filter(Boolean)
                    };
                    return $http.post(REST + '/role/' + $scope.selected.uuid, body, {headers: {'Content-Type': 'application/json'}});
                }).then(function () {
                    flash('success', 'Saved "' + roleName + '": ' + c.total + ' change(s).');
                    return $scope.load(roleName);
                }, function (e) {
                    flash('error', 'Save failed for "' + roleName + '": ' + errText(e));
                }).finally(function () { $scope.saving = false; });
            };

            $window.onbeforeunload = function () { return $scope.changes().total ? 'Unsaved role changes' : undefined; };
            $scope.$on('$destroy', function () { $window.onbeforeunload = null; });

            $scope.load();
        }
    ]);
