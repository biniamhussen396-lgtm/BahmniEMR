"use strict";

angular.module('bahmni.adt')
    .controller('AdtController', ['$scope', '$q', '$http', '$rootScope', 'spinner', 'dispositionService',
        'encounterService', 'bedService', 'appService', 'visitService', '$location', '$window', 'sessionService',
        'messagingService', '$anchorScroll', '$stateParams', 'ngDialog', '$filter', 'auditLogService', '$translate',
        function ($scope, $q, $http, $rootScope, spinner, dispositionService, encounterService, bedService,
            appService, visitService, $location, $window, sessionService, messagingService, $anchorScroll,
            $stateParams, ngDialog, $filter, auditLogService, $translate) {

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
            if (patientUuid) {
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
            // $scope.defaultVisitTypeName = appService.getAppDescriptor().getConfigValue('defaultVisitType');
            $scope.adtObservations = [];
            $scope.dashboardConfig = appService.getAppDescriptor().getConfigValue('dashboard');
            $scope.enableIPDFeature = appService.getAppDescriptor().getConfigValue('enableIPDFeature');
            $scope.enableAutoConvertToIPDVisit = appService.getAppDescriptor().getConfigValue('enableAutoConvertToIPDVisit') || false;
            $scope.getAdtConceptConfig = $scope.dashboardConfig.conceptName;
            $scope.hostData = {
                patient: $scope.patient,
                currentUser: $rootScope.currentUser,
                provider: $rootScope.currentProvider
            };

            var getVisitTypeUuid = function (visitTypeName) {
                var visitType = _.find(visitTypes, {name: visitTypeName});
                return visitType && visitType.uuid || null;
            };

            var defaultVisitTypeUuid = getVisitTypeUuid($scope.defaultVisitTypeName);

            var getCurrentVisitTypeUuid = function () {
                if ($scope.visitSummary && $scope.visitSummary.dateCompleted === null) {
                    return getVisitTypeUuid($scope.visitSummary.visitType);
                }
                return defaultVisitTypeUuid;
            };
            $scope.translateDispositionForBedManagement = function (attribute) {
                var translatedName = Bahmni.Common.Util.TranslationUtil.translateAttribute(attribute, Bahmni.Common.Constants.bedmanagementDisposition, $translate);
                return translatedName;
            };

            var getActionCode = function (concept) {
                var mappingCode = "";
                if (concept.mappings) {
                    concept.mappings.forEach(function (mapping) {
                        var mappingSource = mapping.display.split(":")[0];
                        if (mappingSource === Bahmni.Common.Constants.emrapiConceptMappingSource) {
                            mappingCode = $.trim(mapping.display.split(":")[1]);
                        }
                    });
                }
                return mappingCode;
            };

            var initializeActionConfig = function () {
                var admitActions = appService.getAppDescriptor().getExtensions("org.bahmni.adt.admit.action", "config");
                var transferActions = appService.getAppDescriptor().getExtensions("org.bahmni.adt.transfer.action", "config");
                var referActions = appService.getAppDescriptor().getExtensions("org.bahmni.adt.refer.action", "config");
                var dischargeActions = appService.getAppDescriptor().getExtensions("org.bahmni.adt.discharge.action", "config");
                var undoDischargeActions = appService.getAppDescriptor().getExtensions("org.bahmni.adt.undo.discharge.action", "config");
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
                    actionConfigs[Constants.referCode] = {
                        encounterTypeUuid: encounterConfig.getReferEncounterTypeUuid(),
                        allowedActions: referActions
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
            var getDispositionType = function (mrn, visitUuid) {
                var params = {
                    q: "emrapi.dispositionTypes.referDispositionType",
                    mrn: mrn,
                    visitUuid: visitUuid
                }
                return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                    method: "GET",
                    params: params,
                    withCredentials: true
                });

            };

            var getDispositionActions = function (actions, length) {
                var visitSummary = $scope.visitSummary;
                var stopDate = visitSummary && visitSummary.stopDateTime;
                var isVisitOpen = (stopDate === null);
                if (visitSummary && visitSummary.isDischarged() && isVisitOpen && length < 1) {
                    return filterAction(actions, ["Undo Discharge"]);
                } else if (visitSummary && visitSummary.isAdmitted() && isVisitOpen && length < 1) {
                    return filterAction(actions, ["Transfer Patient"]);
                } else if (visitSummary && length > 0 && isVisitOpen) {
                    return filterAction(actions, ["Refer Patient"]);
                } else {
                    return filterAction(actions, ["Admit Patient"]);
                }
            };

            var getVisit = function () {
                var visitUuid = $stateParams.visitUuid;
                if (visitUuid !== 'undefined' && visitUuid !== 'null' && visitUuid !== '') {
                    return visitService.getVisitSummary(visitUuid).then(function (response) {
                        $scope.visitSummary = new Bahmni.Common.VisitSummary(response.data);
                    });
                } else {
                    $scope.visitSummary = null;
                    return $q.when({ id: 1, status: "Returned from service.", promiseComplete: true });
                }
            };

            var init = function () {
                initializeActionConfig();
                var defaultVisitType = appService.getAppDescriptor().getConfigValue('defaultVisitType');
                var visitTypes = encounterConfig.getVisitTypes();
                $scope.visitControl = new Bahmni.Common.VisitControl(visitTypes, defaultVisitType, visitService);
                $scope.dashboard = Bahmni.Common.DisplayControl.Dashboard.create($scope.dashboardConfig || {}, $filter);
                $scope.sectionGroups = $scope.dashboard.getSections($scope.diseaseTemplates);

                return getVisit().then(dispositionService.getDispositionActions).then(function (response) {
                    if (response.data && response.data.results && response.data.results.length) {
                        var hasBeenReferred = getDispositionType($scope.patient.identifier, $scope.visitSummary.uuid).then(function (Value) {
                            $scope.toReferred = Value.data.length;
                            $scope.dispositionActions = getDispositionActions(response.data.results[0].answers, $scope.toReferred);
                        });
                        if ($scope.visitSummary) {
                            $scope.currentVisitType = $scope.visitSummary.visitType;
                        }
                    }
                });
            };

            $scope.$watch('dispositionAction', function () {
                var dispositionCode;
                if ($scope.dispositionAction) {
                    dispositionCode = getActionCode($scope.dispositionAction);
                }
                $scope.actions = dispositionCode ? actionConfigs[dispositionCode].allowedActions : [];
            });

            $scope.getDisplayForContinuingVisit = function () {
                return "Admit";
            };

            $scope.getDisplay = function (displayFunction, display) {
                if (displayFunction) {
                    return $scope.call(displayFunction);
                }
                return display;
            };

            $scope.startNewVisit = function (visitTypeUuid) {
                if ($scope.visitSummary) {
                    visitService.endVisit($scope.visitSummary.uuid).then(function () {
                        $scope.admit(visitTypeUuid);
                    });
                } else {
                    $scope.admit(visitTypeUuid);
                }
            };

            $scope.cancel = function () {
                $location.url(Bahmni.ADT.Constants.patientsListUrl);
                return $q.when({});
            };

            $scope.call = function (functionName) {
                if (functionName) {
                    return $scope[functionName]();
                } else {
                    return $q.when({});
                }
            };

            $scope.visitExists = function () {
                return $scope.visitSummary ? true : false;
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

                var options = {
                    'patientUuid': $scope.patient.uuid,
                    'encounterUuid': response.encounterUuid,
                    'visitUuid': response.visitUuid
                };
                if (forwardLink) {
                    $window.location = appDescriptor.formatUrl(forwardLink, options);
                }
            };

            var createEncounterAndContinue = function () {
                var currentVisitTypeUuid = getCurrentVisitTypeUuid();
                if (currentVisitTypeUuid !== null) {
                    var encounterData = getEncounterData($scope.encounterConfig.getAdmissionEncounterTypeUuid(), currentVisitTypeUuid);
                    return encounterService.create(encounterData).success(function (response) {
                        logEncounter(response.patientUuid, response.encounterUuid, response.encounterType);
                        if ($scope.visitSummary === null) {
                            visitService.getVisitSummary(response.visitUuid).then(function (response) {
                                $scope.visitSummary = new Bahmni.Common.VisitSummary(response.data);
                            });
                        }
                        forwardUrl(response, "onAdmissionForwardTo");
                    });
                } else if ($scope.defaultVisitTypeName === null) {
                    messagingService.showMessage("error", "MESSAGE_DEFAULT_VISIT_TYPE_NOT_FOUND_KEY");
                } else {
                    messagingService.showMessage("error", "MESSAGE_DEFAULT_VISIT_TYPE_INVALID_KEY");
                }
                return $q.when({});
            };

            $scope.admit = function () {
                if ($scope.visitSummary && $scope.visitSummary.visitType !== $scope.defaultVisitTypeName) {
                    if ($scope.enableAutoConvertToIPDVisit) {
                        messagingService.showMessage("info", $translate.instant("MESSAGE_AUTO_CONVERT_TO_IPD_VISIT", {visitType: $scope.defaultVisitTypeName}));
                        $scope.closeCurrentVisitAndStartNewVisit();
                    } else {
                    ngDialog.openConfirm({
                        template: 'views/visitChangeConfirmation.html',
                        scope: $scope,
                        closeByEscape: true
                    });
                    }
                } else {
                    return createEncounterAndContinue();
                }
                return $q.when({});
            };

            $scope.cancelConfirmationDialog = function () {
                ngDialog.close();
            };

            var logVisit = function (patientUuid, eventType) {
                var messageParams = {visitUuid: $scope.visitSummary.uuid, visitType: $scope.visitSummary.visitType};
                return auditLogService.log(patientUuid, eventType, messageParams, 'MODULE_LABEL_INPATIENT_KEY');
            };

            var logEncounter = function (patientUuid, encounterUuid, encounterType) {
                var messageParams = {encounterUuid: encounterUuid, encounterType: encounterType};
                return auditLogService.log(patientUuid, 'EDIT_ENCOUNTER', messageParams, 'MODULE_LABEL_INPATIENT_KEY');
            };

            $scope.closeCurrentVisitAndStartNewVisit = function () {
                if (defaultVisitTypeUuid !== null) {
                    var encounter = getEncounterData($scope.encounterConfig.getAdmissionEncounterTypeUuid(), defaultVisitTypeUuid);
                    visitService.endVisitAndCreateEncounter($scope.visitSummary.uuid, encounterService.buildEncounter(encounter)).success(function (response) {
                        logVisit(encounter.patientUuid, "CLOSE_VISIT").then(function () {
                            return visitService.getVisitSummary(response.visitUuid).then(function (response) {
                                $scope.visitSummary = new Bahmni.Common.VisitSummary(response.data);
                                return logVisit(encounter.patientUuid, "OPEN_VISIT");
                            }).then(function () {
                                return logEncounter(response.patientUuid, response.encounterUuid, response.encounterType);
                            });
                        }).then(function () {
                            forwardUrl(response, "onAdmissionForwardTo");
                        });
                    });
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

            // BMH 2026-12-12: transfer / discharge / refer must go into the patient's admission visit. Without a
            // visitUuid the server picks the active visit of the LOGIN location's visit location; from Liaison or
            // another ward that is a different visit, so a new visit was opened for the DISCHARGE and the admission
            // visit stayed "Admitted" (patient listed as admitted with no bed).
            var attachToCurrentVisit = function (encounterData) {
                var vs = $scope.visitSummary;
                var open = vs && vs.uuid && !vs.stopDateTime && (vs.dateCompleted === null || vs.dateCompleted === undefined);
                if (open) {
                    encounterData.visitUuid = vs.uuid;
                    encounterData.visitTypeUuid = encounterData.visitTypeUuid || getVisitTypeUuid(vs.visitType) || undefined;
                }
                return encounterData;
            };

            $scope.transfer = function () {
                var encounterData = attachToCurrentVisit(getEncounterData($scope.encounterConfig.getTransferEncounterTypeUuid(), getCurrentVisitTypeUuid()));
                return encounterService.create(encounterData).then(function (response) {
                    logEncounter(response.data.patientUuid, response.data.encounterUuid, response.data.encounterType);
                    forwardUrl(response.data, "onTransferForwardTo");
                });
            };

            $scope.discharge = function () {
                var encounterData = attachToCurrentVisit(getEncounterData($scope.encounterConfig.getDischargeEncounterTypeUuid()));
                return spinner.forPromise(encounterService.discharge(encounterData).then(function (response) {
                    logEncounter(response.data.patientUuid, response.data.encounterUuid, response.data.encounterType);
                    forwardUrl(response.data, "onDischargeForwardTo");
                }));
            };
            $scope.refer = function () {
                var encounterData = attachToCurrentVisit(getEncounterData($scope.encounterConfig.getReferEncounterTypeUuid()));
                return spinner.forPromise(encounterService.discharge(encounterData).then(function (response) {
                    logEncounter(response.data.patientUuid, response.data.encounterUuid, response.data.encounterType);
                    forwardUrl(response.data, "onReferForwardTo");
                }));
            };

            $scope.undoDischarge = function () {
                return spinner.forPromise(encounterService.delete($scope.visitSummary.getDischargeEncounterUuid(), "Undo Discharge")).then(function (response) {
                    var params = {
                        'encounterUuid': $scope.visitSummary.getAdmissionEncounterUuid(),
                        'visitUuid': $scope.visitSummary.uuid
                    };
                    var admissionEncounterType = $scope.encounterConfig.getEncounterTypeByUuid($scope.encounterConfig.getAdmissionEncounterTypeUuid());
                    logEncounter($scope.patient.uuid, params.encounterUuid, admissionEncounterType['name']);
                    forwardUrl(params, "onAdmissionForwardTo");
                });
            };

            spinner.forPromise(init());
            $anchorScroll();
        }
    ]);
