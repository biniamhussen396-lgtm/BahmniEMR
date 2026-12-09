'use strict';

angular.module('bahmni.registration')
    .factory('admittedPatientGuardService', ['$http', '$q', '$filter', 'ngDialog',
        function ($http, $q, $filter, ngDialog) {
            var formatDt = function (dt) {
                if (!dt) { return 'N/A'; }
                try {
                    return $filter('date')(new Date(dt), 'yyyy-MM-dd HH:mm');
                } catch (e) {
                    return String(dt);
                }
            };

            var checkAndNotifyIfAdmitted = function (patient, scope) {
                var patientUuid = patient && patient.uuid ? String(patient.uuid).replace(/^\/+/, '') : '';
                if (!patientUuid) {
                    return $q.when(false);
                }

                var bedReq = $http.get('/openmrs/ws/rest/v1/beds', {
                    params: { patientUuid: patientUuid, v: 'full' },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).catch(function () { return { data: {} }; });

                var visitReq = $http.get('/openmrs/ws/rest/v1/visit', {
                    params: {
                        patient: patientUuid,
                        includeInactive: false,
                        v: 'custom:(uuid,startDatetime,visitType:(name),location:(display),encounters:(uuid,voided,encounterDatetime,encounterType:(name),encounterProviders:(provider:(display,person:(display)))))'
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

                    if (!bedInfo && !admittedVisit) {
                        return false;
                    }

                    var admProvider = '';
                    if (admissionEnc && admissionEnc.encounterProviders && admissionEnc.encounterProviders.length) {
                        var ep = admissionEnc.encounterProviders[0];
                        admProvider = (ep.provider && ep.provider.person && ep.provider.person.display) ||
                            (ep.provider && ep.provider.display) || '';
                    }

                    var admittedAt = (admissionEnc && admissionEnc.encounterDatetime) ||
                        (admittedVisit && admittedVisit.startDatetime) ||
                        (bedInfo && bedInfo.dateCreated) || null;

                    var modalScope = scope.$new();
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
