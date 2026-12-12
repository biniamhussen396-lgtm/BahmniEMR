'use strict';

/*
 * Admission & Visit Status (Bahmni Admin)
 * Finds admitted patients whose visit status is wrong and lets an admin fix it.
 *
 * Reads:  OpenMRS bahmnicore/sql with the global properties
 *           admissionStatus.inpatients, admissionStatus.health, admissionStatus.recentClosures
 * Writes: OpenMRS REST /visit/{uuid} (stopDatetime null = reopen, now = close),
 *         run as the signed-in admin, so every change is audited under that user.
 * The DB trigger trg_prevent_close_admission_visit still refuses to close a visit
 * that holds an admission with no later discharge.
 */
angular.module('bahmni.admin')
    .controller('AdmissionStatusController', ['$scope', '$http', '$q', '$window',
        function ($scope, $http, $q, $window) {
            var REST = '/openmrs/ws/rest/v1';
            var SQL = REST + '/bahmnicore/sql';

            var ISSUE_META = {
                NO_OPEN_VISIT: {label: 'In bed, no open visit', severity: 1, color: '#b91c1c', bg: '#fef2f2',
                    help: 'Orders, notes and lab requests fail to save. Reopen the admission visit.'},
                DEAD_IN_BED: {label: 'Deceased but still in bed', severity: 1, color: '#7f1d1d', bg: '#fee2e2',
                    help: 'Patient is marked dead but still holds a bed. Discharge from the ward/bed management.'},
                ADM_VISIT_CLOSED: {label: 'Admission visit closed', severity: 2, color: '#c2410c', bg: '#fff7ed',
                    help: 'The visit that holds the admission was closed while the patient is still admitted. Another visit is open, so work can continue, but the ward/IPD views may not show the patient correctly.'},
                DISCHARGED_IN_BED: {label: 'Discharged but still in bed', severity: 2, color: '#a16207', bg: '#fefce8',
                    help: 'A discharge was recorded after the last admission but the bed was not released. Release the bed in bed management.'},
                NO_ADMISSION: {label: 'In bed without admission record', severity: 2, color: '#a16207', bg: '#fefce8',
                    help: 'Bed is assigned but no ADMISSION encounter exists. Record the admission (Admit) from the IPD/ADT screen.'},
                EXTRA_OPEN_VISITS: {label: 'Extra open visits', severity: 3, color: '#1d4ed8', bg: '#eff6ff',
                    help: 'Other visits are open beside the admission visit. New notes/orders can land in the wrong visit. Close the extra visit if it is no longer needed.'},
                NOT_IN_BED: {label: 'Admitted, no bed', severity: 4, color: '#475569', bg: '#f1f5f9',
                    help: 'Admitted and not discharged, but no bed is assigned. Either assign a bed or record the discharge.'}
            };
            $scope.issueMeta = ISSUE_META;
            $scope.issueKeys = Object.keys(ISSUE_META);

            $scope.loading = false;
            $scope.busy = {};
            $scope.rows = [];
            $scope.health = {};
            $scope.closures = [];
            $scope.wards = [];
            $scope.counts = {};
            $scope.filter = {ward: '', issue: '', text: '', problemsOnly: true};
            $scope.activeTab = 'patients';
            $scope.status = {message: '', type: 'info'};
            $scope.loadedAt = '';

            function setStatus(type, message) {
                $scope.status = {type: type, message: message};
            }
            $scope.clearStatus = function () { setStatus('info', ''); };
            $scope.setTab = function (t) { $scope.activeTab = t; };

            function runSql(q) {
                return $http.get(SQL, {params: {q: q, t: Date.now()}}).then(function (r) { return r.data || []; });
            }

            function errText(err) {
                var d = err && err.data;
                if (d && d.error && d.error.message) { return d.error.message; }
                if (d && typeof d === 'string') { return d.substring(0, 200); }
                return (err && err.status ? 'HTTP ' + err.status : 'Request failed');
            }

            function parseOtherVisits(s) {
                if (!s) { return []; }
                return String(s).split(';;').map(function (part) {
                    var f = part.split('|');
                    return {
                        uuid: f[0], type: f[1], started: f[2],
                        encounterCount: parseInt(f[3], 10) || 0,
                        admissionCount: parseInt(f[4], 10) || 0
                    };
                });
            }

            function flag(v) { return v === 1 || v === '1' || v === true; }
            function val(v) { return (v === null || v === undefined || v === 'NULL') ? '' : v; }

            function classify(r) {
                var issues = [];
                var inBed = !!val(r.bed) || !!val(r.ward);
                var active = flag(r.activeAdmission);
                var admOpen = !!r.admVisitUuid && !val(r.admVisitStopped);
                var anyOpen = admOpen || r.otherOpen.length > 0;
                if (inBed && flag(r.dead)) { issues.push('DEAD_IN_BED'); }
                if (inBed && !anyOpen) { issues.push('NO_OPEN_VISIT'); }
                if (active && r.admVisitUuid && !admOpen && anyOpen) { issues.push('ADM_VISIT_CLOSED'); }
                if (inBed && !val(r.admittedAt)) { issues.push('NO_ADMISSION'); }
                if (inBed && val(r.admittedAt) && !active) { issues.push('DISCHARGED_IN_BED'); }
                if (admOpen && r.otherOpen.length > 0) { issues.push('EXTRA_OPEN_VISITS'); }
                if (!inBed && active) { issues.push('NOT_IN_BED'); }
                issues.sort(function (a, b) { return ISSUE_META[a].severity - ISSUE_META[b].severity; });
                r.inBed = inBed;
                r.admOpen = admOpen;
                r.issues = issues;
                r.worst = issues.length ? ISSUE_META[issues[0]].severity : 99;
                // Only offer reopen for patients still in a bed; an old admission with no bed needs a discharge, not a reopened visit.
                r.canReopen = inBed && !!r.admVisitUuid && !admOpen && active && !flag(r.dead);
                return r;
            }

            function recount() {
                var c = {total: 0, inBed: 0, healthy: 0, problems: 0};
                $scope.issueKeys.forEach(function (k) { c[k] = 0; });
                $scope.rows.forEach(function (r) {
                    c.total++;
                    if (r.inBed) { c.inBed++; }
                    if (r.issues.length) { c.problems++; } else { c.healthy++; }
                    r.issues.forEach(function (k) { c[k]++; });
                });
                $scope.counts = c;
            }

            $scope.load = function () {
                $scope.loading = true;
                return $q.all([
                    runSql('admissionStatus.inpatients'),
                    runSql('admissionStatus.health').catch(function () { return []; }),
                    runSql('admissionStatus.recentClosures').catch(function () { return []; })
                ]).then(function (res) {
                    var wards = {};
                    $scope.rows = (res[0] || []).map(function (r) {
                        r.otherOpen = parseOtherVisits(r.otherOpenVisits);
                        if (val(r.ward)) { wards[r.ward] = true; }
                        return classify(r);
                    });
                    $scope.wards = Object.keys(wards).sort();
                    $scope.health = (res[1] || [])[0] || {};
                    $scope.closures = res[2] || [];
                    $scope.loadedAt = new Date().toLocaleString();
                    recount();
                }).catch(function (err) {
                    var msg = errText(err);
                    if (/Global property|not found|No query/i.test(msg)) {
                        msg = 'The admissionStatus.* SQL settings are missing on this server. ' + msg;
                    }
                    setStatus('error', 'Could not load data: ' + msg);
                }).finally(function () { $scope.loading = false; });
            };

            $scope.rowMatches = function (r) {
                var f = $scope.filter;
                if (f.problemsOnly && !r.issues.length) { return false; }
                if (f.ward && r.ward !== f.ward) { return false; }
                if (f.issue && r.issues.indexOf(f.issue) < 0) { return false; }
                if (f.text) {
                    var t = f.text.toLowerCase();
                    var hay = [r.identifier, r.name, r.ward, r.room, r.bed, r.admVisitType].join(' ').toLowerCase();
                    if (hay.indexOf(t) < 0) { return false; }
                }
                return true;
            };

            $scope.visibleCount = function () {
                return $scope.rows.filter($scope.rowMatches).length;
            };

            $scope.showIssue = function (k) {
                $scope.filter.issue = ($scope.filter.issue === k) ? '' : k;
                $scope.filter.problemsOnly = true;
                $scope.activeTab = 'patients';
            };

            $scope.dashboardUrl = function (r) {
                return '/bahmni/clinical/#/default/patient/' + r.patientUuid + '/dashboard';
            };

            function updateVisit(uuid, stopDatetime) {
                return $http.post(REST + '/visit/' + uuid, {stopDatetime: stopDatetime}, {
                    headers: {'Content-Type': 'application/json'}
                });
            }

            function nowIso() {
                return moment().format('YYYY-MM-DDTHH:mm:ss.SSSZZ');
            }

            function reopen(r) {
                $scope.busy[r.patientUuid] = true;
                return updateVisit(r.admVisitUuid, null).then(function () {
                    return true;
                }, function (err) {
                    setStatus('error', 'Reopen failed for ' + r.identifier + ': ' + errText(err));
                    return false;
                }).finally(function () { delete $scope.busy[r.patientUuid]; });
            }

            $scope.reopenAdmissionVisit = function (r) {
                if (!r.canReopen) { return; }
                var msg = 'Reopen the admission visit for ' + r.identifier + ' ' + (r.name || '') + '?\n\n' +
                    'Visit: ' + r.admVisitType + ' (started ' + r.admVisitStarted + ', closed ' + r.admVisitStopped +
                    (r.admVisitClosedBy ? ' by ' + r.admVisitClosedBy : '') + ')';
                if (!$window.confirm(msg)) { return; }
                reopen(r).then(function (ok) {
                    if (ok) { setStatus('success', 'Admission visit reopened for ' + r.identifier + '.'); }
                    return $scope.load();
                });
            };

            $scope.reopenAllCritical = function () {
                var list = $scope.rows.filter(function (r) {
                    return r.canReopen && r.issues.indexOf('NO_OPEN_VISIT') >= 0;
                });
                if (!list.length) { return; }
                if (!$window.confirm('Reopen the admission visit for ' + list.length +
                        ' patient(s) who are in a bed with no open visit?')) { return; }
                var done = 0;
                var chain = $q.when();
                list.forEach(function (r) {
                    chain = chain.then(function () { return reopen(r).then(function (ok) { if (ok) { done++; } }); });
                });
                chain.then(function () {
                    if (done === list.length) { setStatus('success', 'Reopened ' + done + ' admission visit(s).'); }
                    return $scope.load();
                });
            };

            $scope.closeExtraVisit = function (r, v) {
                if (v.admissionCount > 0) {
                    setStatus('error', 'That visit holds an admission and cannot be closed here.');
                    return;
                }
                var msg = 'Close the extra ' + v.type + ' visit for ' + r.identifier + ' ' + (r.name || '') + '?\n\n' +
                    'Started ' + v.started + ', ' + v.encounterCount + ' encounter(s).';
                if (v.encounterCount > 0) {
                    msg += '\nIts encounters stay in the record; only the visit is ended.';
                }
                msg += '\nThe admission visit (' + (r.admVisitType || '-') + ') stays open.';
                if (!$window.confirm(msg)) { return; }
                $scope.busy[v.uuid] = true;
                updateVisit(v.uuid, nowIso()).then(function () {
                    setStatus('success', v.type + ' visit closed for ' + r.identifier + '.');
                    return $scope.load();
                }, function (err) {
                    setStatus('error', 'Close failed for ' + r.identifier + ': ' + errText(err));
                }).finally(function () { delete $scope.busy[v.uuid]; });
            };

            $scope.exportCsv = function () {
                var head = ['Identifier', 'Name', 'Ward', 'Room', 'Bed', 'Admitted', 'Admission visit', 'Visit started',
                    'Visit closed', 'Closed by', 'Other open visits', 'Problems'];
                var lines = [head];
                $scope.rows.filter($scope.rowMatches).forEach(function (r) {
                    lines.push([r.identifier, r.name, r.ward, r.room, r.bed, r.admittedAt, r.admVisitType,
                        r.admVisitStarted, val(r.admVisitStopped), val(r.admVisitClosedBy),
                        r.otherOpen.map(function (v) { return v.type + ' (' + v.started + ')'; }).join('; '),
                        r.issues.map(function (k) { return ISSUE_META[k].label; }).join('; ')]);
                });
                var csv = lines.map(function (l) {
                    return l.map(function (c) {
                        var s = val(c) + '';
                        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
                    }).join(',');
                }).join('\n');
                var blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'admission-status-' + moment().format('YYYY-MM-DD-HHmm') + '.csv';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            };

            $scope.load();
        }]);
