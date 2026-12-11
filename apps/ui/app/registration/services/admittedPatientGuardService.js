'use strict';

angular.module('bahmni.registration')
    .factory('admittedPatientGuardService', ['$http', '$q', '$filter', '$rootScope', 'ngDialog',
        function ($http, $q, $filter, $rootScope, ngDialog) {
            var toOpenmrsDate = function (dt) {
                var d = dt instanceof Date ? dt : new Date();
                var p = function (n) { return (n < 10 ? '0' : '') + n; };
                return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) +
                    'T' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds()) + '.000+0000';
            };

            var formatDt = function (dt) {
                if (!dt) { return 'N/A'; }
                try {
                    return $filter('date')(new Date(dt), 'yyyy-MM-dd HH:mm');
                } catch (e) {
                    return String(dt);
                }
            };

            var checkAndNotifyIfAdmitted = function (patient, scope, options) {
                var patientUuid = patient && patient.uuid ? String(patient.uuid).replace(/^\/+/, '') : '';
                if (!patientUuid) {
                    return $q.when(false);
                }
                var blockActiveVisit = !!(options && options.blockActiveVisit);

                var bedReq = $http.get('/openmrs/ws/rest/v1/beds', {
                    params: { patientUuid: patientUuid, v: 'full' },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).catch(function () { return { data: {} }; });

                var visitReq = $http.get('/openmrs/ws/rest/v1/visit', {
                    params: {
                        patient: patientUuid,
                        includeInactive: false,
                        v: 'custom:(uuid,startDatetime,visitType:(uuid,name),location:(uuid,display),encounters:(uuid,voided,encounterDatetime,encounterType:(name),location:(uuid,display),encounterProviders:(provider:(display,person:(display)))))'
                    },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).catch(function () { return { data: {} }; });

                return $q.all([bedReq, visitReq]).then(function (results) {
                    var bedData = (results[0] && results[0].data) || {};
                    var bedResults = bedData.results || [];
                    var bedInfo = bedResults.length ? bedResults[0] : null;

                    var visits = (results[1] && results[1].data && results[1].data.results) || [];
                    var admittedVisit = null;
                    var admissionEnc = null;

                    visits.forEach(function (v) {
                        var encs = (v.encounters || []).filter(function (e) { return !e.voided; });
                        var adm = encs.find(function (e) { return e.encounterType && e.encounterType.name === 'ADMISSION'; });
                        var dis = encs.find(function (e) { return e.encounterType && e.encounterType.name === 'DISCHARGE'; });
                        if (adm && !dis) {
                            admittedVisit = v;
                            admissionEnc = adm;
                        }
                    });

                    var isAdmitted = !!(bedInfo || admittedVisit);
                    var activeVisit = visits.length ? visits[0] : null;
                    if (!isAdmitted && (!blockActiveVisit || !activeVisit)) {
                        return false;
                    }

                    var modalScope = scope.$new();
                    modalScope.isActiveVisitOnly = !isAdmitted;

                    if (isAdmitted) {
                        var admProvider = '';
                        if (admissionEnc && admissionEnc.encounterProviders && admissionEnc.encounterProviders.length) {
                            var ep = admissionEnc.encounterProviders[0];
                            admProvider = (ep.provider && ep.provider.person && ep.provider.person.display) ||
                                (ep.provider && ep.provider.display) || '';
                        }
                        var admittedAt = (admissionEnc && admissionEnc.encounterDatetime) ||
                            (admittedVisit && admittedVisit.startDatetime) ||
                            (bedInfo && bedInfo.dateCreated) || null;
                        modalScope.admittedAlertInfo = {
                            patientName: patient.name || ((patient.givenName || '') + ' ' + (patient.familyName || '')).trim() || patient.display || 'Patient',
                            patientIdentifier: patient.identifier || (patient.identifiers && patient.identifiers[0] && patient.identifiers[0].identifier) || 'N/A',
                            wardName: (bedInfo && bedInfo.wardName) || (admittedVisit && admittedVisit.location && admittedVisit.location.display) || 'Inpatient Ward',
                            roomName: (bedInfo && bedInfo.physicalLocationName) || 'N/A',
                            bedNumber: (bedInfo && bedInfo.bedNumber) ? ('#' + bedInfo.bedNumber) : 'Assigned (No Bed #)',
                            admittedAtFormatted: formatDt(admittedAt),
                            visitType: (admittedVisit && admittedVisit.visitType && admittedVisit.visitType.name) || 'Inpatient Visit',
                            admittedBy: admProvider
                        };
                    } else {
                        var encs = (activeVisit.encounters || []).filter(function (e) { return !e.voided; });
                        encs.sort(function (a, b) { return new Date(b.encounterDatetime || 0) - new Date(a.encounterDatetime || 0); });
                        var lastEnc = encs.length ? encs[0] : null;
                        var lastProv = '';
                        if (lastEnc && lastEnc.encounterProviders && lastEnc.encounterProviders.length) {
                            var lep = lastEnc.encounterProviders[0];
                            lastProv = (lep.provider && lep.provider.person && lep.provider.person.display) ||
                                (lep.provider && lep.provider.display) || '';
                        }
                        modalScope.admittedAlertInfo = {
                            patientName: patient.name || ((patient.givenName || '') + ' ' + (patient.familyName || '')).trim() || patient.display || 'Patient',
                            patientIdentifier: patient.identifier || (patient.identifiers && patient.identifiers[0] && patient.identifiers[0].identifier) || 'N/A',
                            wardName: (activeVisit.location && activeVisit.location.display) || (lastEnc && lastEnc.location && lastEnc.location.display) || 'Active Visit Area',
                            roomName: (lastEnc && lastEnc.encounterType && lastEnc.encounterType.name) || 'Active Visit',
                            bedNumber: formatDt(activeVisit.startDatetime),
                            admittedAtFormatted: formatDt(activeVisit.startDatetime),
                            visitType: (activeVisit.visitType && activeVisit.visitType.name) || 'Visit',
                            admittedBy: lastProv
                        };
                        modalScope.visitLocations = [];
                        modalScope.changeLoc = { selected: null, saving: false, msg: '', err: '' };
                        $http.get('/openmrs/ws/rest/v1/location', {
                            cache: true,
                            params: { tag: 'Visit Location', v: 'custom:(uuid,display)' },
                            headers: { 'Disable-Error-Interceptor': 'true' }
                        }).then(function (lResp) {
                            modalScope.visitLocations = ((lResp.data && lResp.data.results) || []).filter(function (l) {
                                return l && l.uuid && (!activeVisit.location || l.uuid !== activeVisit.location.uuid);
                            });
                        }).catch(function () {});

                        modalScope.changeActiveVisitLocation = function () {
                            modalScope.changeLoc.msg = '';
                            modalScope.changeLoc.err = '';
                            var target = modalScope.changeLoc.selected;
                            if (!target || !target.uuid) {
                                modalScope.changeLoc.err = 'Please select a new location.';
                                return;
                            }
                            modalScope.changeLoc.saving = true;
                            var vtReq = $http.get('/openmrs/ws/rest/v1/visittype', {
                                cache: true,
                                params: { v: 'custom:(uuid,name)' },
                                headers: { 'Disable-Error-Interceptor': 'true' }
                            }).then(function (vtResp) {
                                var list = (vtResp.data && vtResp.data.results) || [];
                                var targetLower = (target.display || '').trim().toLowerCase();
                                var match = list.find(function (x) { return x.name && x.name.trim().toLowerCase() === targetLower; });
                                if (match && match.uuid) return match.uuid;
                                if ($rootScope._hasEntityMappingSql === false) return null;
                                return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                                    params: { q: 'emrapi.sqlSearch.getVisitTypeFromEntityMapping', uuid: target.uuid },
                                    headers: { 'Disable-Error-Interceptor': 'true' }
                                }).then(function (r) {
                                    return (Array.isArray(r.data) && r.data[0] && r.data[0].entity2_uuid) || null;
                                }).catch(function () {
                                    $rootScope._hasEntityMappingSql = false;
                                    return null;
                                });
                            }).catch(function () { return null; });

                            var encTypeReq = $rootScope._cachedRegEncTypeUuid
                                ? $q.when($rootScope._cachedRegEncTypeUuid)
                                : $http.get('/openmrs/ws/rest/v1/encountertype', {
                                    cache: true,
                                    params: { v: 'custom:(uuid,name)' },
                                    headers: { 'Disable-Error-Interceptor': 'true' }
                                }).then(function (r) {
                                    var list = (r.data && r.data.results) || [];
                                    var reg = list.find(function (x) { return x.name === 'REG'; }) || list[0];
                                    $rootScope._cachedRegEncTypeUuid = (reg && reg.uuid) || 'd352e230-5e07-11ef-8f7c-0242ac120002';
                                    return $rootScope._cachedRegEncTypeUuid;
                                }).catch(function () { return 'd352e230-5e07-11ef-8f7c-0242ac120002'; });

                            $q.all([vtReq, encTypeReq]).then(function (res) {
                                var newVtUuid = res[0];
                                var regEncUuid = res[1];
                                var upd = { location: target.uuid };
                                if (newVtUuid) upd.visitType = newVtUuid;
                                return $http.post('/openmrs/ws/rest/v1/visit/' + encodeURIComponent(activeVisit.uuid), upd, { withCredentials: true })
                                    .then(function (vUpdResp) {
                                        var hasEncAtLoc = encs.some(function (e) {
                                            return e.location && e.location.uuid === target.uuid;
                                        });
                                        if (!hasEncAtLoc && regEncUuid) {
                                            var provUuid = ($rootScope.currentProvider && $rootScope.currentProvider.uuid) || null;
                                            var srvDate = vUpdResp && vUpdResp.headers && vUpdResp.headers('Date');
                                            var encDateObj = srvDate ? new Date(new Date(srvDate).getTime() - 2000) : new Date(Date.now() - 120000);
                                            var encBody = {
                                                encounterDatetime: toOpenmrsDate(encDateObj),
                                                patient: patientUuid,
                                                encounterType: regEncUuid,
                                                location: target.uuid,
                                                visit: activeVisit.uuid
                                            };
                                            if (provUuid) {
                                                encBody.encounterProviders = [{ provider: provUuid, encounterRole: 'a0b03050-c99b-11e0-9572-0800200c9a66' }];
                                            }
                                            return $http.post('/openmrs/ws/rest/v1/encounter', encBody, {
                                                withCredentials: true,
                                                headers: { 'Disable-Error-Interceptor': 'true' }
                                            }).then(function () { return vUpdResp; });
                                        }
                                        return vUpdResp;
                                    });
                            }).then(function (vUpdResp) {
                                modalScope.changeLoc.saving = false;
                                modalScope.admittedAlertInfo.wardName = target.display;
                                if (vUpdResp && vUpdResp.data && vUpdResp.data.visitType && vUpdResp.data.visitType.display) {
                                    modalScope.admittedAlertInfo.visitType = vUpdResp.data.visitType.display;
                                }
                                modalScope.changeLoc.msg = 'Active visit location changed to ' + target.display + '!';
                            }).catch(function (err) {
                                modalScope.changeLoc.saving = false;
                                var fe = err && err.data && err.data.error && err.data.error.fieldErrors;
                                var feMsg = fe ? Object.keys(fe).map(function (k) { return k + ': ' + (fe[k] && fe[k][0] && fe[k][0].message || ''); }).join('; ') : '';
                                modalScope.changeLoc.err = feMsg || (err && err.data && err.data.error && err.data.error.message) || 'Failed to change active visit location.';
                            });
                        };
                    }

                    ngDialog.open({
                        template: 'views/admittedPatientAlert.html',
                        className: 'ngdialog-theme-default',
                        scope: modalScope,
                        closeByEscape: true
                    });

                    return true;
                });
            };

            return {
                checkAndNotifyIfAdmitted: checkAndNotifyIfAdmitted
            };
        }]);
