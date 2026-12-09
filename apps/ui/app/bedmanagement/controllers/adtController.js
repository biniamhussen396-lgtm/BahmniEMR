"use strict";

angular.module('bahmni.ipd')
    .controller('AdtController', ['$scope', '$q', '$http', '$rootScope', 'spinner', 'dispositionService',
        'encounterService', 'bedService', 'appService', 'patientService', 'visitService', '$location', '$window', 'sessionService',
        'messagingService', '$anchorScroll', '$stateParams', 'ngDialog', '$filter', '$state', '$translate',
        function ($scope, $q, $http, $rootScope, spinner, dispositionService, encounterService, bedService,
            appService, patientService, visitService, $location, $window, sessionService, messagingService, $anchorScroll,
            $stateParams, ngDialog, $filter, $state, $translate) {

            var configDefaultVisitType = appService.getAppDescriptor().getConfigValue('defaultVisitType');
            $scope.defaultVisitTypeName = configDefaultVisitType;

            var getPatientAdmission = function (uuid) {
                if (!uuid) {
                    return $q.when([]);
                }
                return $http({
                    method: "GET",
                    url: '/openmrs/ws/rest/v1/obs',
                    params: {
                        patient: uuid,
                        concept: '27d77d35-dca7-4912-b234-ed39a086b4ac',
                        v: 'custom:(value)',
                        limit: 1
                    },
                    withCredentials: true,
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).then(function (response) {
                    var results = (response.data && response.data.results) || [];
                    if (results.length > 0 && results[0].value) {
                        return [{ ward: results[0].value }];
                    }
                    return [];
                }).catch(function (error) {
                    console.warn('Could not fetch patient admission ward (non-fatal):', error);
                    return [];
                });
            };

            var patientUuid = $stateParams.patientUuid || ($scope.patient && $scope.patient.uuid);
            $scope.admissionPaymentInfo = null;
            var loadAdmissionPaymentStatus = function (pUuid) {
                if (!pUuid) { return; }
                var vPromise = $stateParams.visitUuid
                    ? $q.when($stateParams.visitUuid)
                    : $http.get('/openmrs/ws/rest/v1/visit', {
                        params: { patient: pUuid, includeInactive: false, v: 'custom:(uuid)' },
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    }).then(function (r) {
                        var res = (r.data && r.data.results) || [];
                        if (res.length) {
                            return res[res.length - 1].uuid;
                        }
                        // Fallback to latest closed visit (or 'none' for global bypass) when OPD visit was already stopped before bed admission
                        return $http.get('/openmrs/ws/rest/v1/visit', {
                            params: { patient: pUuid, includeInactive: true, limit: 1, v: 'custom:(uuid)' },
                            headers: { 'Disable-Error-Interceptor': 'true' }
                        }).then(function (r2) {
                            var res2 = (r2.data && r2.data.results) || [];
                            return res2.length ? res2[0].uuid : 'none';
                        }).catch(function () { return 'none'; });
                    });
                vPromise.then(function (vUuid) {
                    return $http.get('/billing-bridge/api/admission-balance/' + encodeURIComponent(vUuid || 'none'), {
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    });
                }).then(function (balResp) {
                    if (balResp && balResp.data) {
                        $scope.admissionPaymentInfo = balResp.data;
                    }
                }).catch(function () {});
            };

            $scope.isAdmissionPaymentPaid = function () {
                if (!$scope.admissionPaymentInfo) { return false; }
                if ($scope.admissionPaymentInfo.bypassed) { return true; }
                var st = $scope.admissionPaymentInfo.status;
                return (st === 'APPROVED' || st === 'DISCHARGE_CLEARED') && ($scope.admissionPaymentInfo.deposit_paid > 0);
            };

            $scope.getAdmissionPaymentDisplay = function () {
                if ($scope.admissionPaymentInfo && $scope.admissionPaymentInfo.bypassed) {
                    return 'BYPASSED';
                }
                if (!$scope.admissionPaymentInfo || !$scope.admissionPaymentInfo.has_admission_deposit) {
                    return 'Not Paid';
                }
                var st = $scope.admissionPaymentInfo.status;
                if (st === 'PENDING' || st === 'NONE' || ($scope.admissionPaymentInfo.deposit_paid <= 0 && st !== 'DISCHARGE_CLEARED')) {
                    return 'Not Paid';
                }
                return st;
            };

            if (patientUuid) {
                loadAdmissionPaymentStatus(patientUuid);
                getPatientAdmission(patientUuid).then(function (data) {
                    if (data && data.length > 0 && data[0].ward) {
                        $scope.defaultVisitType = data[0].ward;
                        $scope.defaultVisitTypeName = data[0].ward;
                        defaultVisitTypeUuid = getVisitTypeUuid($scope.defaultVisitTypeName);
                    }
                });
            }


            var actionConfigs = {};
            var encounterConfig = $rootScope.encounterConfig;
            var locationUuid = sessionService.getLoginLocationUuid();
            var visitTypes = encounterConfig.getVisitTypes();
            var customVisitParams = Bahmni.IPD.Constants.visitRepresentation;
            $scope.assignBedsPrivilege = Bahmni.IPD.Constants.assignBedsPrivilege;
            var hideStartNewVisitPopUp = appService.getAppDescriptor().getConfigValue('hideStartNewVisitPopUp');
            $scope.adtObservations = [];
            $scope.dashboardConfig = appService.getAppDescriptor().getConfigValue('dashboard');
            $scope.expectedDateOfDischargeConceptName = appService.getAppDescriptor().getConfigValue('expectedDateOfDischarge') || "";
            $scope.getAdmitConceptConfig = $scope.dashboardConfig.admitConceptName;
            $scope.getDischargeConceptConfig = $scope.dashboardConfig.dischargeConceptName;
            $scope.getTransferConceptConfig = $scope.dashboardConfig.transferConceptName;
            $scope.editMode = false;
            $scope.buttonClicked = false;

            var getVisitTypeUuid = function (visitTypeName) {
                var visitType = _.find(visitTypes, {name: visitTypeName});
                return (visitType && visitType.uuid) || null;
            };

            var defaultVisitTypeUuid = getVisitTypeUuid($scope.defaultVisitTypeName);

            var getCurrentVisitTypeUuid = function () {
                if ($scope.visitSummary && !$scope.visitSummary.stopDateTime) {
                    return getVisitTypeUuid($scope.visitSummary.visitType);
                }
                return defaultVisitTypeUuid;
            };

            var initializeActionConfig = function () {
                var admitActions = appService.getAppDescriptor().getExtensions("org.bahmni.ipd.admit.action", "config");
                var transferActions = appService.getAppDescriptor().getExtensions("org.bahmni.ipd.transfer.action", "config");
                var dischargeActions = appService.getAppDescriptor().getExtensions("org.bahmni.ipd.discharge.action", "config");
                var undoDischargeActions = appService.getAppDescriptor().getExtensions("org.bahmni.ipd.undo.discharge.action", "config");
                if (encounterConfig) {
                    var Constants = Bahmni.Common.Constants;
                    actionConfigs[Constants.admissionCode] = {
                        encounterTypeUuid: encounterConfig.getAdmissionEncounterTypeUuid(),
                        allowedActions: admitActions
                    };
                    actionConfigs[Constants.dischargeCode] = {
                        encounterTypeUuid: encounterConfig.getDischargeEncounterTypeUuid(),
                        allowedActions: dischargeActions
                    };
                    actionConfigs[Constants.transferCode] = {
                        encounterTypeUuid: encounterConfig.getTransferEncounterTypeUuid(),
                        allowedActions: transferActions
                    };
                    actionConfigs[Constants.undoDischargeCode] = {
                        encounterTypeUuid: encounterConfig.getDischargeEncounterTypeUuid(),
                        allowedActions: undoDischargeActions
                    };
                }
            };

            var filterAction = function (actions, actionTypes) {
                return _.filter(actions, function (action) {
                    return actionTypes.indexOf(action.name.name) >= 0;
                });
            };

            var getDispositionActions = function (actions) {
                var visitSummary = $scope.visitSummary;
                var stopDate = visitSummary && visitSummary.stopDateTime;
                var isVisitOpen = (stopDate === null);
                if (visitSummary && visitSummary.isDischarged() && isVisitOpen) {
                    return filterAction(actions, ["Undo Discharge"]);
                } else if (visitSummary && visitSummary.isAdmitted() && isVisitOpen) {
                    return filterAction(actions, ["Transfer Patient", "Discharge Patient"]);
                } else {
                    return filterAction(actions, ["Admit Patient"]);
                }
            };

            var getPatientSpecificActiveVisits = function (response) {
                var currentActiveVisit = _.last(response.data.results);
                return currentActiveVisit ? currentActiveVisit.uuid : null;
            };

            var getVisit = function () {
                var getNoVisitPromise = function () {
                    $scope.visitSummary = null;
                    return $q.when({id: 1, status: "Returned from service.", promiseComplete: true});
                };
                if ($scope.patient) {
                    return visitService.search({patient: $scope.patient.uuid, v: customVisitParams, includeInactive: false}).then(function (visitsResponse) {
                        var results = (visitsResponse.data && visitsResponse.data.results) || [];
                        if (results.length > 1) {
                            return $q.all(results.map(function (v) {
                                return visitService.getVisitSummary(v.uuid).then(function (r) {
                                    return new Bahmni.Common.VisitSummary(r.data);
                                }).catch(function () { return null; });
                            })).then(function (summaries) {
                                var admitted = _.find(summaries, function (s) {
                                    return s && s.isAdmitted() && !s.isDischarged();
                                });
                                $scope.visitSummary = admitted || _.last(_.compact(summaries)) || null;
                            });
                        }
                        var visitUuid = getPatientSpecificActiveVisits(visitsResponse);
                        if (visitUuid) {
                            return visitService.getVisitSummary(visitUuid).then(function (response) {
                                $scope.visitSummary = new Bahmni.Common.VisitSummary(response.data);
                            });
                        } else {
                            return getNoVisitPromise();
                        }
                    });
                } else {
                    return getNoVisitPromise();
                }
            };

            $scope.showAdtButtons = function () {
                return $state.current.name === "bedManagement.patient" && !$scope.editMode;
            };

            var init = function () {
                initializeActionConfig();
                $scope.encounterConfig = $scope.$parent.encounterConfig;
                $scope.currentVisitTypeUuid = getCurrentVisitTypeUuid();
                var defaultVisitType = appService.getAppDescriptor().getConfigValue('defaultVisitType');
                var visitTypes = encounterConfig.getVisitTypes();
                $scope.visitControl = new Bahmni.Common.VisitControl(visitTypes, defaultVisitType, visitService);
                $scope.dashboard = Bahmni.Common.DisplayControl.Dashboard.create($scope.dashboardConfig || {}, $filter);
                $scope.sectionGroups = $scope.dashboard.getSections($scope.diseaseTemplates);
                return getVisit().then(dispositionService.getDispositionActions).then(function (response) {
                    if (response.data && response.data.results && response.data.results.length) {
                        $scope.dispositionActions = getDispositionActions(response.data.results[0].answers);
                        if ($scope.visitSummary) {
                            $scope.currentVisitType = $scope.visitSummary.visitType;
                        }
                    }
                });
            };

            var getEncounterData = function (encounterTypeUuid, visitTypeUuid) {
                var encounterData = {};
                encounterData.patientUuid = $scope.patient.uuid;
                encounterData.encounterTypeUuid = encounterTypeUuid;
                encounterData.visitTypeUuid = visitTypeUuid;
                encounterData.observations = $scope.adtObservations;
                encounterData.observations = _.filter(encounterData.observations, function (observation) {
                    return !_.isEmpty(observation.value);
                });
                encounterData.locationUuid = locationUuid;
                return encounterData;
            };

            var forwardUrl = function (response, option) {
                var appDescriptor = appService.getAppDescriptor();
                var forwardLink = appDescriptor.getConfig(option);
                forwardLink = forwardLink && forwardLink.value;

                var bedId = _.get($rootScope.bedDetails, 'bedId') || _.get($rootScope.selectedBedInfo, 'bed.bedId');
                var options = {
                    'patientUuid': $scope.patient.uuid,
                    'encounterUuid': response.encounterUuid,
                    'visitUuid': response.visitUuid,
                    'bedId': bedId
                };
                if (forwardLink) {
                    $state.transitionTo("bedManagement.patient", options, {
                        reload: true, inherit: false, notify: true
                    });
                }
            };

            var createEncounterAndContinue = function (targetVisitTypeUuid) {
                var currentVisitTypeUuid = targetVisitTypeUuid || getCurrentVisitTypeUuid();
                if (currentVisitTypeUuid !== null) {
                    var encounterData = getEncounterData($scope.encounterConfig.getAdmissionEncounterTypeUuid(), currentVisitTypeUuid);
                    return spinner.forPromise(encounterService.create(encounterData).then(function (response) {
                        if ($scope.visitSummary === null) {
                            visitService.getVisitSummary(response.data.visitUuid).then(function (response) {
                                $scope.visitSummary = new Bahmni.Common.VisitSummary(response.data);
                            });
                        }
                        assignBedToPatient($rootScope.selectedBedInfo.bed, response.data.patientUuid, response.data.encounterUuid);
                        forwardUrl(response.data, "onAdmissionForwardTo");
                    }));
                } else if ($scope.defaultVisitTypeName === null) {
                    messagingService.showMessage("error", "MESSAGE_DEFAULT_VISIT_TYPE_NOT_FOUND_KEY");
                } else {
                    messagingService.showMessage("error", "MESSAGE_DEFAULT_VISIT_TYPE_INVALID_KEY");
                }
                return $q.when({});
            };

            var getTargetWardVisitTypeUuid = function () {
                var wardName = _.get($rootScope.selectedBedInfo, 'wardName');
                var roomName = _.get($rootScope.selectedBedInfo, 'roomName');
                return getVisitTypeUuid(wardName) || getVisitTypeUuid(roomName) || defaultVisitTypeUuid;
            };

            var assignBedToPatient = function (bed, patientUuid, encounterUuid) {
                spinner.forPromise(bedService.assignBed(bed.bedId, patientUuid, encounterUuid).then(function () {
                    bed.status = "OCCUPIED";
                    $scope.$emit("event:patientAssignedToBed", $rootScope.selectedBedInfo.bed);
                    messagingService.showMessage("info", $translate.instant("BED") + " " + bed.bedNumber + " " + $translate.instant("IS_SUCCESSFULLY_ASSIGNED_MESSAGE"));
                }));
            };

            var setButtonClicked = function () {
                $scope.buttonClicked = true;
            };

            var unsetButtonClicked = function () {
                $scope.buttonClicked = false;
            };

            $scope.admit = function () {
                setButtonClicked();
                if (angular.isUndefined($rootScope.selectedBedInfo.bed)) {
                    messagingService.showMessage("error", "SELECT_BED_TO_ADMIT_PATIENT_DEFAULT_MESSAGE");
                    unsetButtonClicked();
                } else {
                    ngDialog.openConfirm({
                        template: 'views/admitConfirmation.html',
                        scope: $scope,
                        closeByEscape: true,
                        className: "ngdialog-theme-default ng-dialog-adt-popUp",
                        preCloseCallback: unsetButtonClicked
                    });
                }
                return $q.when({});
            };

            $scope.cancelConfirmationDialog = function () {
                ngDialog.close();
            };

            $scope.closeCurrentVisitAndStartNewVisit = function (targetVisitTypeUuid) {
                var visitTypeToStart = targetVisitTypeUuid || getTargetWardVisitTypeUuid();
                if (visitTypeToStart !== null) {
                    var oldVisitUuid = $scope.visitSummary && $scope.visitSummary.uuid;
                    var encounter = getEncounterData($scope.encounterConfig.getAdmissionEncounterTypeUuid(), visitTypeToStart);
                    return spinner.forPromise(visitService.endVisitAndCreateEncounter(oldVisitUuid, encounterService.buildEncounter(encounter)).then(function (response) {
                        ngDialog.close();
                        if (oldVisitUuid && response.data && response.data.visitUuid && oldVisitUuid !== response.data.visitUuid) {
                            $http.post('/billing-bridge/api/admission-deposit/transfer-visit', {
                                from_visit_uuid: oldVisitUuid,
                                to_visit_uuid: response.data.visitUuid
                            }, { headers: { 'Disable-Error-Interceptor': 'true' } }).catch(function () {});
                        }
                        spinner.forPromise(visitService.getVisitSummary(response.data.visitUuid).then(function (response) {
                            $scope.visitSummary = new Bahmni.Common.VisitSummary(response.data);
                        }));
                        assignBedToPatient($rootScope.selectedBedInfo.bed, response.data.patientUuid, response.data.encounterUuid);
                        forwardUrl(response.data, "onAdmissionForwardTo");
                    }));
                } else if ($scope.defaultVisitTypeName === null) {
                    messagingService.showMessage("error", "MESSAGE_DEFAULT_VISIT_TYPE_NOT_FOUND_KEY");
                } else {
                    messagingService.showMessage("error", "MESSAGE_DEFAULT_VISIT_TYPE_INVALID_KEY");
                }
                ngDialog.close();
                return $q.when({});
            };

            $scope.continueWithCurrentVisit = function () {
                createEncounterAndContinue();
                ngDialog.close();
            };

            spinner.forPromise(init());

            $scope.disableAdmitButton = function () {
                return (!($rootScope.patient && !$rootScope.bedDetails)) || $scope.buttonClicked;
            };

            $scope.disableTransfer = function () {
                return (!($rootScope.patient && $rootScope.bedDetails && !isCurrentPatientPresentOnSelectedBed())) || $scope.buttonClicked;
            };

            var isCurrentPatientPresentOnSelectedBed = function () {
                if ($rootScope.selectedBedInfo.bed) {
                    return $rootScope.selectedBedInfo.bed.bedId === $rootScope.bedDetails.bedId;
                }
                return false;
            };
            $scope.disableDischargeButton = function () {
                return (!($rootScope.patient && $rootScope.bedDetails && isCurrentPatientPresentOnSelectedBed())) || $scope.buttonClicked;
            };

            $scope.disableReturnToOpdButton = function () {
                return (!($rootScope.patient && !$rootScope.bedDetails)) || $scope.buttonClicked;
            };

            $scope.returnToOpd = { reason: '', error: '' };
            $scope.setReturnReason = function (txt) {
                $scope.returnToOpd.reason = txt;
                $scope.returnToOpd.error = '';
            };

            $scope.openReturnToOpd = function () {
                setButtonClicked();
                $scope.returnToOpd = { reason: 'No available bed in ward', error: '' };
                ngDialog.openConfirm({
                    template: 'views/returnToOpdConfirmation.html',
                    scope: $scope,
                    closeByEscape: true,
                    className: "ngdialog-theme-default ng-dialog-adt-popUp",
                    preCloseCallback: unsetButtonClicked
                });
            };

            $scope.confirmReturnToOpd = function () {
                var reason = ($scope.returnToOpd && $scope.returnToOpd.reason || '').trim();
                if (!reason) {
                    $scope.returnToOpd.error = 'Please enter a reason for returning the patient.';
                    return;
                }
                $scope.returnToOpd.error = '';
                var visitUuid = ($scope.visitSummary && $scope.visitSummary.uuid) || $stateParams.visitUuid;
                var findVisitPromise = visitUuid
                    ? $q.when(visitUuid)
                    : $http.get('/openmrs/ws/rest/v1/visit', {
                        params: { patient: $scope.patient.uuid, includeInactive: false, v: 'custom:(uuid)' }
                    }).then(function (r) {
                        var res = (r.data && r.data.results) || [];
                        return res.length ? res[res.length - 1].uuid : null;
                    });

                return spinner.forPromise(findVisitPromise.then(function (vUuid) {
                    if (!vUuid) {
                        messagingService.showMessage('error', 'No active visit found for this patient.');
                        ngDialog.close();
                        return;
                    }
                    var encPromise = $http.get('/openmrs/ws/rest/v1/encounter', {
                        params: {
                            patient: $scope.patient.uuid,
                            v: 'custom:(uuid,visit:(uuid),obs:(uuid,voided,concept:(uuid),value:(uuid),groupMembers:(uuid,voided,concept:(uuid),value:(uuid))))'
                        }
                    });
                    var noteConceptPromise = dispositionService.getDispositionNoteConcept();

                    return $q.all([encPromise, noteConceptPromise]).then(function (results) {
                        var encounters = (results[0].data && results[0].data.results) || [];
                        var noteConceptUuid = _.get(results[1], 'data.results[0].uuid') || 'd36f63e1-5e07-11ef-8f7c-0242ac120002';
                        var voidPromises = [];
                        var ADMIT_CONCEPT_UUID = 'd36dd2e4-5e07-11ef-8f7c-0242ac120002';
                        encounters.forEach(function (enc) {
                            if (enc.visit && enc.visit.uuid === vUuid && enc.obs) {
                                enc.obs.forEach(function (o) {
                                    if (o.voided) { return; }
                                    var hasAdmitMember = _.some(o.groupMembers || [], function (m) {
                                        return !m.voided && m.value && m.value.uuid === ADMIT_CONCEPT_UUID;
                                    });
                                    if (hasAdmitMember || (o.value && o.value.uuid === ADMIT_CONCEPT_UUID)) {
                                        voidPromises.push($http.delete('/openmrs/ws/rest/v1/obs/' + o.uuid, {
                                            params: { reason: 'Returned from Bed Management: ' + reason }
                                        }).catch(function () { return null; }));
                                    }
                                });
                            }
                        });

                        var notePromise = $q.when(null);
                        var visitTypeUuid = ($scope.visitSummary && !$scope.visitSummary.stopDateTime)
                            ? getVisitTypeUuid($scope.visitSummary.visitType)
                            : defaultVisitTypeUuid;
                        var encTypes = ($rootScope.encounterConfig && $rootScope.encounterConfig.encounterTypes) || {};
                        var consultTypeUuid = ($rootScope.encounterConfig && typeof $rootScope.encounterConfig.getConsultationEncounterTypeUuid === 'function' && $rootScope.encounterConfig.getConsultationEncounterTypeUuid()) ||
                            encTypes.Consultation || encTypes.CONSULTATION;
                        if (consultTypeUuid && visitTypeUuid) {
                            notePromise = encounterService.create({
                                patientUuid: $scope.patient.uuid,
                                encounterTypeUuid: consultTypeUuid,
                                visitTypeUuid: visitTypeUuid,
                                locationUuid: locationUuid,
                                observations: [{
                                    concept: { uuid: 'd36f108c-5e07-11ef-8f7c-0242ac120002' },
                                    groupMembers: [
                                        {
                                            concept: { uuid: 'd36e97b8-5e07-11ef-8f7c-0242ac120002' },
                                            value: { uuid: 'e14bd13f-a598-4584-b40a-37ed065365df' }
                                        },
                                        {
                                            concept: { uuid: noteConceptUuid },
                                            value: 'Returned from Bed Management (No Bed): ' + reason
                                        }
                                    ]
                                }]
                            }).catch(function () { return null; });
                        }

                        return $q.all(voidPromises.concat([notePromise])).then(function () {
                            ngDialog.close();
                            messagingService.showMessage('info', 'Patient returned to OPD: ' + reason);
                            $state.go('home', {}, { reload: true });
                        });
                    });
                }));
            };

            $scope.transfer = function () {
                setButtonClicked();
                if (angular.isUndefined($rootScope.selectedBedInfo.bed) || $rootScope.selectedBedInfo.bed.bedId === $rootScope.bedDetails.bedId) {
                    messagingService.showMessage("error", "SELECT_BED_TO_TRANSFER_MESSAGE");
                } else {
                    ngDialog.openConfirm({
                        template: 'views/transferConfirmation.html',
                        scope: $scope,
                        closeByEscape: true,
                        className: "ngdialog-theme-default ng-dialog-adt-popUp",
                        preCloseCallback: unsetButtonClicked
                    });
                }
            };

            var reloadStateWithContextParams = function () {
                var selectedBedInfo = $rootScope.selectedBedInfo;
                var options = {
                    patientUuid: $scope.patient.uuid,
                    context: {
                        roomName: selectedBedInfo.roomName,
                        department: {
                            uuid: selectedBedInfo.wardUuid,
                            name: selectedBedInfo.wardName,
                            roomName: selectedBedInfo.roomName
                        }
                    }
                };
                $state.transitionTo("bedManagement.patient", options, {
                    reload: true, inherit: false, notify: true
                });
            };

            var disableButton = function () {
                $scope.isDisabled = true;
            };

            $scope.transferConfirmation = function () {
                var encounterData = getEncounterData($scope.encounterConfig.getTransferEncounterTypeUuid(), getCurrentVisitTypeUuid());
                disableButton();
                spinner.forPromise(bedService.getCompleteBedDetailsByBedId($rootScope.selectedBedInfo.bed.bedId).then(function (response) {
                    var bedDetails = response.data;
                    if (!bedDetails.patients.length) {
                        spinner.forPromise(encounterService.create(encounterData).then(function (response) {
                            assignBedToPatient($rootScope.selectedBedInfo.bed, response.data.patientUuid, response.data.encounterUuid);
                            ngDialog.close();
                            forwardUrl(response.data, "onTransferForwardTo");
                        }));
                    } else {
                        showErrorMessage(bedDetails);
                        reloadStateWithContextParams();
                    }
                }));
            };

            $scope.dischargeFeeState = { confirmed: false };
            $scope.requiresFeeConfirmation = function () {
                if (!$scope.admissionPaymentInfo || $scope.admissionPaymentInfo.bypassed) {
                    return false;
                }
                var st = $scope.admissionPaymentInfo.status;
                if (st === 'DISCHARGE_CLEARED') {
                    return false;
                }
                if (st === 'EXHAUSTED' || st === 'PENDING' || st === 'NONE') {
                    return true;
                }
                return ($scope.admissionPaymentInfo.remaining_deposit || 0) < 0;
            };

            $scope.discharge = function () {
                setButtonClicked();
                if (!$rootScope.bedDetails.bedNumber) {
                    messagingService.showMessage("error", "SELECT_BED_TO_DISCHARGE_MESSAGE");
                    unsetButtonClicked();
                } else {
                    $scope.dischargeFeeState.confirmed = false;
                    visitService.search({patient: $scope.patient.uuid, v: customVisitParams, includeInactive: false}).then(function (visitResponse) {
                        var visitUuid = getPatientSpecificActiveVisits(visitResponse);
                        if (!visitUuid) {
                            messagingService.showMessage("error", "NO_ACTIVE_VISIT_MESSAGE");
                            unsetButtonClicked();
                        } else {
                            $http.get('/billing-bridge/api/admission-balance/' + encodeURIComponent(visitUuid), {
                                headers: { 'Disable-Error-Interceptor': 'true' }
                            }).then(function (balResp) {
                                if (balResp && balResp.data) {
                                    $scope.admissionPaymentInfo = balResp.data;
                                }
                            }).catch(function () {}).finally(function () {
                                ngDialog.openConfirm({
                                    template: 'views/dischargeConfirmation.html',
                                    scope: $scope,
                                    closeByEscape: true,
                                    className: "ngdialog-theme-default ng-dialog-adt-popUp",
                                    preCloseCallback: unsetButtonClicked
                                });
                            });
                        }
                    });
                }
            };

            $scope.dischargeConfirmation = function () {
                var encounterData = getEncounterData($scope.encounterConfig.getDischargeEncounterTypeUuid(), getCurrentVisitTypeUuid());
                return spinner.forPromise(encounterService.discharge(encounterData).then(function (response) {
                    ngDialog.close();
                    forwardUrl(response.data, "onDischargeForwardTo");
                    var bedNumber = _.get($rootScope.bedDetails, 'bedNumber') || _.get($rootScope.selectedBedInfo, 'bed.bedNumber');
                    messagingService.showMessage('info', $translate.instant("SUCCESSFULLY_DISCHARGED_MESSAGE", {bed: bedNumber}));
                }));
            };

            var showErrorMessage = function (bedDetails) {
                var patient = bedDetails.patients[0];
                var identifier = patient.display && patient.display.split(" - ")[0];
                patient.identifiers[0].identifier = identifier;
                messagingService.showMessage('error', $translate.instant("SELECT_AVAILABLE_BED_DEFAULT_MESSAGE", {identifier: identifier}));
                $scope.cancelConfirmationDialog();
            };

            $scope.admitConfirmation = function () {
                spinner.forPromise(bedService.getCompleteBedDetailsByBedId($rootScope.selectedBedInfo.bed.bedId).then(function (response) {
                    var bedDetails = response.data;
                    if (bedDetails.patients.length) {
                        showErrorMessage(bedDetails);
                        reloadStateWithContextParams();
                        return;
                    }
                    var targetVisitTypeUuid = getTargetWardVisitTypeUuid();
                    if ($scope.visitSummary && !$scope.visitSummary.stopDateTime && targetVisitTypeUuid && getVisitTypeUuid($scope.visitSummary.visitType) !== targetVisitTypeUuid) {
                        $scope.closeCurrentVisitAndStartNewVisit(targetVisitTypeUuid);
                    } else {
                        createEncounterAndContinue(targetVisitTypeUuid);
                        $scope.cancelConfirmationDialog();
                    }
                }));
            };
        }
    ]);
