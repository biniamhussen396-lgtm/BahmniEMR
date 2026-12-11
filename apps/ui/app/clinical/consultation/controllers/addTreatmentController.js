'use strict';

angular.module('bahmni.clinical')
    .controller('AddTreatmentController', ['$scope', '$http','$rootScope', 'contextChangeHandler', 'treatmentConfig', 'drugService',
        '$timeout', 'clinicalAppConfigService', 'ngDialog', '$window', 'messagingService', 'appService', 'activeDrugOrders',
        'orderSetService', '$q', 'locationService', 'spinner', '$translate', '$state', 'cdssService', 'observationsService', 'diagnosisService', 'visitService', 'drugCatalogService',
        function ($scope, $http, $rootScope, contextChangeHandler, treatmentConfig, drugService, $timeout,
                  clinicalAppConfigService, ngDialog, $window, messagingService, appService, activeDrugOrders,
                  orderSetService, $q, locationService, spinner, $translate, $state, cdssService, observationsService, diagnosisService, visitService, drugCatalogService) {
            var DateUtil = Bahmni.Common.Util.DateUtil;
            var DrugOrderViewModel = Bahmni.Clinical.DrugOrderViewModel;
            var scrollTop = _.partial($window.scrollTo, 0, 0);
            var allowPrescriptionWithOutICD11 = appService.getAppDescriptor().getConfigValue("allowPrescriptionWithOutICD11")

            $scope.showOrderSetDetails = true;
            $scope.addTreatment = true;
            $scope.canOrderSetBeAdded = true;
            $scope.isSearchDisabled = false;
            $scope.cdssEnabled = false;
            $scope.clearButtonClicked = false;
            $scope.conceptSource = localStorage.getItem("conceptSource") || "";
            $scope.dispensingUnits = [];
            $scope.selectedDispensingUnit = null;

            drugCatalogService.loadDaguCatalog();
            drugCatalogService.loadDaguStock();

            $scope.selectedDrugStock = function () {
                if (!$scope.treatment || !$scope.treatment.drug || !$scope.treatment.drug.uuid) {
                    return null;
                }
                return drugCatalogService.getDrugStock($scope.treatment.drug.uuid);
            };

            $scope.isSelectedDrugNotInDagu = function () {
                if (!$scope.treatment || !$scope.treatment.drug || !$scope.treatment.drug.uuid) {
                    return false;
                }
                return drugCatalogService.isDrugInDagu($scope.treatment.drug.uuid, $scope.treatment.drug.name) === false;
            };

            $scope.isSelectedDrugInDagu = function () {
                if (!$scope.treatment || !$scope.treatment.drug || !$scope.treatment.drug.uuid) {
                    return false;
                }
                return drugCatalogService.isDrugInDagu($scope.treatment.drug.uuid, $scope.treatment.drug.name) === true;
            };

            locationService.getAllByTag('Drug dispensing unit').then(function (response) {
                $scope.dispensingUnits = response.data.results || [];
                var savedDuName = localStorage.getItem('eapts_selected_dispensing_unit');
                if (savedDuName) {
                    var matched = _.find($scope.dispensingUnits, function (du) { return du.name === savedDuName; });
                    if (matched) {
                        $scope.selectedDispensingUnit = matched;
                    }
                }
            });

            $scope.onDispensingUnitChange = function () {
                if ($scope.selectedDispensingUnit) {
                    localStorage.setItem('eapts_selected_dispensing_unit', $scope.selectedDispensingUnit.name);
                    $http.post('/eapts/setInstitution', {
                        name: $scope.selectedDispensingUnit.name
                    }).catch(function () {});
                }
            };

            $scope.allMedicinesInPrescriptionAvailableForIPD = appService.getAppDescriptor().getConfigValue("allMedicinesInPrescriptionAvailableForIPD") !== null ? appService.getAppDescriptor().getConfigValue("allMedicinesInPrescriptionAvailableForIPD") : true;
            var currentVisitType;
            if ($scope.allMedicinesInPrescriptionAvailableForIPD) {
                visitService.search(
                    {patient: $state.params.patientUuid, includeInactive: false, v: "custom:(uuid,visitType,startDatetime,stopDatetime,location,encounters:(uuid))"}
                ).then(function (response) {
                    currentVisitType = response.data.results[0].visitType.display;
                });
            }

            $scope.getFilteredOrderSets = function (searchTerm) {
                if (searchTerm && searchTerm.length >= 3) {
                    orderSetService.getOrderSetsByQuery(searchTerm).then(function (response) {
                        $scope.orderSets = response.data.results;
                        _.each($scope.orderSets, function (orderSet) {
                            _.each(orderSet.orderSetMembers, setUpOrderSetTransactionalData);
                        });
                    });
                } else {
                    $scope.orderSets = {};
                }
            };

            $scope.treatmentActionLinks = clinicalAppConfigService.getTreatmentActionLink();

            var preFetchDrugsForGivenConceptSet = function () {
                drugService.getSetMembersOfConcept(treatmentConfig.getDrugConceptSet()).then(function (result) {
                    $scope.drugs = result.map(Bahmni.Clinical.DrugSearchResult.create);
                });
            };
            if (treatmentConfig.isDropDownForGivenConceptSet()) {
                preFetchDrugsForGivenConceptSet();
            }
            if (treatmentConfig.isAutoCompleteForAllConcepts()) {
                $scope.getDrugs = function (request) {
                    return drugService.search(request.term);
                };
            }
            if (treatmentConfig.isAutoCompleteForGivenConceptSet()) {
                $scope.getDrugs = function (request) {
                    return drugService.getSetMembersOfConcept(treatmentConfig.getDrugConceptSet(), request.term);
                };
            }

            $scope.doseFractions = treatmentConfig.getDoseFractions();
            $scope.hideOrderSet = treatmentConfig.inputOptionsConfig.hideOrderSet;

            $scope.showDoseFractions = treatmentConfig.inputOptionsConfig.showDoseFractions;
            $scope.isDoseFractionsAvailable = function () {
                return $scope.doseFractions && !_.isEmpty($scope.doseFractions) ? true : false;
            };

            $scope.isRuleMode = function (treatment) {
                if (treatment.dosingRule != undefined || treatment.dosingRule != null) {
                    return true;
                }
                return false;
            };

            $scope.isSelected = function (drug) {
                var selectedDrug = $scope.treatment.drug;
                return selectedDrug && drug.drug.name === selectedDrug.name;
            };

            $scope.selectFromDefaultDrugList = function () {
                $scope.onSelect($scope.treatment.selectedItem);
            };
            
            $scope.checkPatientDiagnoses = function () {
                const identifier = $scope.patient.identifier;
                $scope.prescriptionAllowed = true;
                var params = {
                    q: "emrapi.checkPatientDiagnoses",
                    identifier: identifier
                };

                if (identifier) {
                    return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                        method: "GET",
                        params: params,
                        withCredentials: true
                    }).then(function (response) {
                        if (response.data[0].No_of_diag === 0 && !allowPrescriptionWithOutICD11) {
                            $scope.prescriptionAllowed = false;
                            messagingService.showMessage('error', "Prescriptions without a diagnosis are not allowed. Please go to the Diagnosis tab and record the patient's diagnosis first.");
                        }
                    }).catch(function (error) {
                        console.error("Error occurred:", error);
                        throw error;
                    });
                }
            };

            $scope.auditOptions = function () {
                return appService
                    .getAppDescriptor()
                    .getConfigValue('cdssDismissalOptionsToDisplay');
            };

            $scope.submitAudit = function (index) {
                var patientUuid = $scope.patient.uuid;
                var message = $scope.newAlerts[index].summary.replace(/"/g, '');
                var eventType = 'Dismissed: ' + $scope.treatment.audit;
                $scope.newAlerts.splice(index, 1);
                return drugService
                    .cdssAudit(patientUuid, eventType, message, 'CDSS')
                    .then(function () {
                        $scope.treatment.audit = '';
                    });
            };

            $scope.$on('$stateChangeStart', function () {
                if ($scope.addForm.$dirty && !$scope.clearButtonClicked) {
                    $state.dirtyConsultationForm = true;
                }
            });

            $scope.$on("event:changes-saved", function () {
                $scope.addForm.$dirty = false;
            });

            var postSave = $rootScope.$on('event:save-successful', function () {
                getAlerts();
            });

            $scope.$on('$destroy', function () {
                postSave();
            });

            var markVariable = function (variable) {
                $scope[variable] = true;
                $timeout(function () {
                    $scope[variable] = false;
                });
            };

            var markEitherVariableDrugOrUniformDrug = function (drug) {
                if (drug.isVariableDosingType()) {
                    markVariable('editDrugEntryVariableFrequency');
                } else {
                    markVariable('editDrugEntryUniformFrequency');
                }
            };

            markVariable("startNewDrugEntry");

            var setDrugOrderBeingEdited, clearHighlights;
            (function () {
                var drugOrderBeingEdited = null;

                setDrugOrderBeingEdited = function (drugOder) {
                    drugOrderBeingEdited = drugOder;
                };

                clearHighlights = function () {
                    $scope.treatments.forEach(setIsNotBeingEdited);
                    $scope.orderSetTreatments.forEach(setIsNotBeingEdited);
                    if (drugOrderBeingEdited) {
                        drugOrderBeingEdited.isBeingEdited = false;
                        drugOrderBeingEdited.isDiscontinuedAllowed = true;
                    }
                };
            })();

            var encounterDate = DateUtil.parse($scope.consultation.encounterDateTime);
            var newTreatment = function () {
                var newTreatment = new Bahmni.Clinical.DrugOrderViewModel(treatmentConfig, null, encounterDate);
                newTreatment.isEditAllowed = false;
                return newTreatment;
            };

            $scope.treatment = newTreatment();
            treatmentConfig.durationUnits.forEach(function (durationUnit) {
                if (_.isEqual(durationUnit, $scope.treatment.durationUnit)) {
                    $scope.treatment.durationUnit = durationUnit;
                }
            });

            var watchFunctionForQuantity = function () {
                var treatment = $scope.treatment;
                return {
                    uniformDosingType: treatment.uniformDosingType,
                    variableDosingType: treatment.variableDosingType,
                    doseUnits: treatment.doseUnits,
                    duration: treatment.duration,
                    durationUnit: treatment.durationUnit
                };
            };

            (function () {
                drugService.getCdssEnabled().then(function (response) {
                    $scope.cdssEnabled = response.data;
                });
            })();

            var isSameDrugBeingDiscontinuedAndOrdered = function () {
                var existingTreatment = false;
                angular.forEach($scope.consultation.discontinuedDrugs, function (drugOrder) {
                    if (drugOrder.dtpCases) {
                        return;
                    }
                    if (_.some($scope.treatments, function (treatment) {
                        return treatment.getDisplayName() === drugOrder.getDisplayName() && treatment.careSetting === drugOrder.careSetting;
                    }) && drugOrder.isMarkedForDiscontinue) {
                        existingTreatment = true;
                    }
                });
                return existingTreatment;
            };

            var clearOtherDrugOrderActions = function (drugOrders) {
                drugOrders.forEach(function (drugOrder) {
                    drugOrder.isDiscontinuedAllowed = true;
                    drugOrder.isBeingEdited = false;
                });
            };

            var setNonCodedDrugConcept = function (treatment) {
                if (treatment.drugNonCoded) {
                    treatment.concept = treatmentConfig.nonCodedDrugconcept;
                }
            };

            $scope.refillDrug = function (drugOrder, alreadyActiveSimilarOrder) {
                $scope.bulkSelectCheckbox = false;
                var existingOrderStopDate = alreadyActiveSimilarOrder ? alreadyActiveSimilarOrder.effectiveStopDate : null;
                var refillDrugOrder = drugOrder.refill(existingOrderStopDate);
                setNonCodedDrugConcept(refillDrugOrder);
                setDrugOrderBeingEdited(drugOrder);
                $scope.treatments.push(refillDrugOrder);
                markVariable("startNewDrugEntry");
                ngDialog.close();
            };

            $scope.refillOrderSet = function (drugOrder) {
                ngDialog.close();
                var drugOrdersOfOrderGroup = _.filter($scope.consultation.activeAndScheduledDrugOrders, function (treatment) {
                    return treatment.orderGroupUuid === drugOrder.orderGroupUuid;
                });

                var refilledOrderGroupOrders = [];
                drugOrdersOfOrderGroup.forEach(function (drugOrder) {
                    setNonCodedDrugConcept(drugOrder);
                    if (drugOrder.effectiveStopDate) {
                        refilledOrderGroupOrders.push(drugOrder.refill());
                    }
                });

                setSortWeightForOrderSetDrugs(refilledOrderGroupOrders);

                // Fetch the orderSet for the drugOrder
                var matchedOrderSet = _.find(orderSets, { uuid: drugOrder.orderSetUuid });

                // Find the drugs in ordered DrugOrderSet which matches with the matchedOrderSet SetMembers
                var orderSetMembersOfMatchedOrderSet = matchedOrderSet.orderSetMembers;
                var matchedMembers = [];

                _.each(refilledOrderGroupOrders, function (drugOrder) {
                    _.each(orderSetMembersOfMatchedOrderSet, function (orderSetMember) {
                        if (orderSetMember.orderTemplate.drug) {
                            if (orderSetMember.orderTemplate.drug.uuid === _.get(drugOrder, 'drug.uuid')) { matchedMembers.push(orderSetMember); }
                        } else {
                            if (orderSetMember.concept.uuid === drugOrder.concept.uuid) { matchedMembers.push(orderSetMember); }
                        }
                    });
                });

                var listOfPromises = _.map(matchedMembers, function (eachMember, index) {
                    if (eachMember.orderTemplate) {
                        var doseUnits = eachMember.orderTemplate.dosingInstructions.doseUnits;
                        var baseDose = eachMember.orderTemplate.dosingInstructions.dose;
                        var drugName = eachMember.orderTemplate.concept.name;
                        return orderSetService.getCalculatedDose($scope.patient.uuid, drugName, baseDose, doseUnits, $scope.newOrderSet.name)
                                     .then(function (calculatedDosage) {
                                         refilledOrderGroupOrders[index].uniformDosingType.dose = calculatedDosage.dose;
                                         refilledOrderGroupOrders[index].uniformDosingType.doseUnits = calculatedDosage.doseUnit;
                                         refilledOrderGroupOrders[index].calculateQuantityAndUnit();
                                     });
                    }
                });

                spinner.forPromise($q.all(listOfPromises).then(function () {
                    Array.prototype.push.apply($scope.treatments, refilledOrderGroupOrders);
                }));
            };

            $scope.$on("event:refillDrugOrder", function (event, drugOrder, alreadyActiveSimilarOrder) {
                // Todo -- Removed orderset refill logic , since its needs more analysis

                /* if (drugOrder.orderGroupUuid) {
                    ngDialog.open({
                        template: 'consultation/views/treatmentSections/refillDrugOrderSetModal.html',
                        scope: $scope,
                        data: {
                            drugOrder: drugOrder,
                            alreadyActiveSimilarOrder: alreadyActiveSimilarOrder
                        }
                    });
                    $scope.popupActive = true;
                    return;
                } */

                $scope.refillDrug(drugOrder, alreadyActiveSimilarOrder);
                getAlerts();
            });

            var refillDrugOrders = function (drugOrders) {
                drugOrders.forEach(function (drugOrder) {
                    setNonCodedDrugConcept(drugOrder);
                    if (drugOrder.effectiveStopDate) {
                        var refill = drugOrder.refill();
                        $scope.treatments.push(refill);
                    }
                });
            };

            $scope.$on("event:sectionUpdated", function (event, drugOrder) {
                _.remove($scope.consultation.activeAndScheduledDrugOrders, function (activeOrder) {
                    return activeOrder.uuid === drugOrder.uuid;
                });
            });

            $scope.$on("event:refillDrugOrders", function (event, drugOrders) {
                $scope.bulkSelectCheckbox = false;
                refillDrugOrders(drugOrders);
                getAlerts();
            });

            $scope.$on("event:updateDrugOrderType", function (event, drugOrder) {
                $scope.treatments.push(drugOrder);
            });

            $scope.$on("event:discontinueDrugOrder", function (event, drugOrder) {
                drugOrder.isMarkedForDiscontinue = true;
                drugOrder.isEditAllowed = false;
                drugOrder.dateStopped = DateUtil.now();
                $scope.consultation.discontinuedDrugs.push(drugOrder);
                $scope.minDateStopped = DateUtil.getDateWithoutTime(drugOrder.effectiveStartDate < DateUtil.now() ? drugOrder.effectiveStartDate : DateUtil.now());
            });

            $scope.$on("event:undoDiscontinueDrugOrder", function (event, drugOrder) {
                $scope.consultation.discontinuedDrugs = _.reject($scope.consultation.discontinuedDrugs, function (removableOrder) {
                    return removableOrder.uuid === drugOrder.uuid;
                });
                $scope.consultation.removableDrugs = _.reject($scope.consultation.removableDrugs, function (removableOrder) {
                    return removableOrder.previousOrderUuid === drugOrder.uuid;
                });
                drugOrder.orderReasonConcept = null;
                drugOrder.dateStopped = null;
                drugOrder.orderReasonText = null;
                drugOrder.isMarkedForDiscontinue = false;
                drugOrder.isEditAllowed = true;
            });

            var selectDrugFromDropdown = function (drug_) {
                if (treatmentConfig.isDropDownForGivenConceptSet()) {
                    $scope.treatment.selectedItem = _.find($scope.drugs, function (drug) {
                        return drug.drug.uuid === drug_.uuid;
                    });
                }
            };

            $scope.$on("event:reviseDrugOrder", function (event, drugOrder, drugOrders) {
                clearOtherDrugOrderActions(drugOrders);
                drugOrder.isBeingEdited = true;
                drugOrder.isDiscontinuedAllowed = false;
                $scope.treatments.forEach(setIsNotBeingEdited);
                setDrugOrderBeingEdited(drugOrder);
                var existingPendingIndex = _.findIndex($scope.treatments, function (t) {
                    return (t.previousOrderUuid && t.previousOrderUuid === drugOrder.uuid) ||
                           (t.dtpOriginalOrderUuid && t.dtpOriginalOrderUuid === drugOrder.uuid);
                });
                $scope.treatment = drugOrder.revise();
                selectDrugFromDropdown(drugOrder.drug);
                markEitherVariableDrugOrUniformDrug($scope.treatment);
                $scope.treatment.currentIndex = existingPendingIndex !== -1 ? existingPendingIndex : $scope.treatments.length;
                if ($scope.treatment.frequencyType === Bahmni.Clinical.Constants.dosingTypes.variable) {
                    $scope.treatment.isUniformFrequency = false;
                }
                $scope.treatment.quantity = $scope.treatment.quantity ? $scope.treatment.quantity : null;
            });

            $scope.$watch(watchFunctionForQuantity, function () {
                $scope.treatment.calculateQuantityAndUnit();
            }, true);

            $scope.calculateDose = function (treatment) {
                if (treatment.dosingRule != null || treatment.dosingRule != undefined) {
                    var visitUuid = treatmentConfig.orderSet.calculateDoseOnlyOnCurrentVisitValues ? $scope.activeVisit.uuid : undefined;
                    var calculatedDose = orderSetService.getCalculatedDose($scope.patient.uuid, treatment.drug.name, treatment.uniformDosingType.dose, treatment.uniformDosingType.doseUnits, '', treatment.dosingRule, visitUuid);
                    treatment.dosingRule = undefined;
                    calculatedDose.then(function (calculatedDosage) {
                        treatment.uniformDosingType.dose = calculatedDosage.dose;
                        treatment.calculateQuantityAndUnit();
                        return treatment;
                    });
                    return treatment;
                }
            };

            $scope.$watch('calculateDose', $scope.treatment, true);

            $scope.getFinalDosingUnits = function (treatment) {
                const ruleUnitList = $scope.ruleUnitsMap && $scope.ruleUnitsMap[treatment.dosingRule] ? $scope.ruleUnitsMap[treatment.dosingRule] : [];
                if ($scope.isRuleMode(treatment) && ruleUnitList.length > 0) {
                    return treatmentConfig.getDoseUnits().filter(function (unitMap) {
                        if (ruleUnitList.includes(unitMap.name)) {
                            return unitMap;
                        }
                    });
                } else {
                    return treatmentConfig.getDoseUnits();
                }
            };

            $scope.add = function () {
                var treatments = $scope.treatments;
                if (($scope.addTreatmentWithPatientWeight.hasOwnProperty('duration') && ($scope.obs.length == 0 ||
                        (($scope.currentEpoch - $scope.obs[0].observationDateTime) / 1000 > $scope.addTreatmentWithPatientWeight.duration))) ||
                    ($scope.addTreatmentWithDiagnosis.hasOwnProperty('order') && $scope.confirmedDiagnoses.length == 0)) {
                    return;
                }
                if ($scope.allMedicinesInPrescriptionAvailableForIPD && currentVisitType === 'IPD') {
                    $scope.treatment.careSetting = Bahmni.Clinical.Constants.careSetting.inPatient;
                }
                if ($scope.treatment.isNewOrderSet) {
                    treatments = $scope.orderSetTreatments;
                }
                $scope.treatment.dosingInstructionType = Bahmni.Clinical.Constants.flexibleDosingInstructionsClass;
                if ($scope.treatment.isNonCodedDrug) {
                    $scope.treatment.drugNonCoded = $scope.treatment.drugNameDisplay;
                }
                $scope.treatment.setUniformDoseFraction();
                if ($scope.selectedDispensingUnit) {
                    $scope.treatment.dispensingUnit = $scope.selectedDispensingUnit;
                }
                var newDrugOrder = $scope.treatment;
                setNonCodedDrugConcept($scope.treatment);

                if ($scope.treatment.isDtpEdit) {
                    var currentDrugUuid = $scope.treatment.drug ? $scope.treatment.drug.uuid : null;
                    var currentDrugName = $scope.treatment.getDisplayName ? $scope.treatment.getDisplayName() : ($scope.treatment.drugNameDisplay || '');
                    var drugChanged = ($scope.treatment.dtpOriginalDrugUuid !== currentDrugUuid) ||
                        (!currentDrugUuid && $scope.treatment.dtpOriginalDrugName !== currentDrugName);
                    var origOrder = $scope.treatment.dtpOriginalOrder;
                    if (drugChanged) {
                        if (origOrder && !origOrder.isMarkedForDiscontinue) {
                            $rootScope.$broadcast("event:discontinueDrugOrder", origOrder);
                            origOrder.orderReasonText = "DTP Resolved - Drug Changed" + ($scope.treatment.dtpPhysicianReason ? ": " + $scope.treatment.dtpPhysicianReason : "");
                            origOrder.dtpHandledByDrugChange = true;
                        }
                        $scope.treatment.action = Bahmni.Clinical.Constants.orderActions.new;
                        $scope.treatment.previousOrderUuid = undefined;
                        $scope.treatment.orderGroupUuid = undefined;
                        $scope.treatment.dtpActionTaken = 'DRUG_CHANGED';
                    } else {
                        if (origOrder && origOrder.isMarkedForDiscontinue) {
                            $rootScope.$broadcast("event:undoDiscontinueDrugOrder", origOrder);
                            origOrder.dtpHandledByDrugChange = false;
                        }
                        $scope.treatment.action = Bahmni.Clinical.Constants.orderActions.revise;
                        $scope.treatment.previousOrderUuid = $scope.treatment.dtpOriginalOrderUuid;
                        $scope.treatment.dtpActionTaken = 'REGIMEN_EDITED';
                    }
                }

                newDrugOrder.calculateEffectiveStopDate();

                if (getConflictingDrugOrder(newDrugOrder)) {
                    if ($scope.alreadyActiveSimilarOrder.isNewOrderSet) {
                        $scope.conflictingIndex = _.findIndex($scope.orderSetTreatments, $scope.alreadyActiveSimilarOrder);
                    } else {
                        $scope.conflictingIndex = _.findIndex($scope.treatments, $scope.alreadyActiveSimilarOrder);
                    }
                    ngDialog.open({
                        template: 'consultation/views/treatmentSections/conflictingDrugOrderModal.html',
                        scope: $scope
                    });
                    $scope.popupActive = true;
                    return;
                }
                if (!$scope.treatment.quantity) {
                    $scope.treatment.quantity = 0;
                }

                if ($scope.treatment.isBeingEdited) {
                    treatments.splice($scope.treatment.currentIndex, 1, $scope.treatment);
                    $scope.treatment.isBeingEdited = false;
                    getAlerts();
                } else {
                    treatments.push($scope.treatment);
                    getAlerts();
                }
                $scope.clearForm();
            };

            var getAlerts = function () {
                return cdssService.getAlerts($scope.cdssEnabled, $scope.consultation, $scope.patient);
            };

            var getConflictingDrugOrder = function (newDrugOrder) {
                var allDrugOrders = $scope.treatments.concat($scope.orderSetTreatments);
                allDrugOrders = _.reject(allDrugOrders, newDrugOrder);
                var unsavedNotBeingEditedOrders = _.filter(allDrugOrders, { isBeingEdited: false });
                var existingDrugOrders;
                if (newDrugOrder.isBeingEdited || newDrugOrder.isDtpEdit) {
                    existingDrugOrders = _.reject($scope.consultation.activeAndScheduledDrugOrders, function (order) {
                        return (newDrugOrder.previousOrderUuid && order.uuid === newDrugOrder.previousOrderUuid) ||
                               (newDrugOrder.dtpOriginalOrderUuid && order.uuid === newDrugOrder.dtpOriginalOrderUuid);
                    });
                } else {
                    existingDrugOrders = $scope.consultation.activeAndScheduledDrugOrders;
                }
                existingDrugOrders = existingDrugOrders.concat(unsavedNotBeingEditedOrders);

                var potentiallyOverlappingOrders = existingDrugOrders.filter(function (drugOrder) {
                    return (drugOrder.getDisplayName() === newDrugOrder.getDisplayName() && drugOrder.overlappingScheduledWith(newDrugOrder) && newDrugOrder.careSetting === drugOrder.careSetting);
                });

                setEffectiveDates(newDrugOrder, potentiallyOverlappingOrders);

                var alreadyActiveSimilarOrders = existingDrugOrders.filter(function (drugOrder) {
                    return (drugOrder.getDisplayName() === newDrugOrder.getDisplayName() && drugOrder.overlappingScheduledWith(newDrugOrder) && newDrugOrder.careSetting === drugOrder.careSetting);
                });

                if (alreadyActiveSimilarOrders.length > 0) {
                    $scope.alreadyActiveSimilarOrder = _.sortBy(potentiallyOverlappingOrders, 'effectiveStartDate').reverse()[0];
                    return $scope.alreadyActiveSimilarOrder;
                }
                return false;
            };

            var isEffectiveStartDateSameAsToday = function (newDrugOrder) {
                return DateUtil.isSameDate(newDrugOrder.effectiveStartDate, DateUtil.parse(newDrugOrder.encounterDate)) &&
                    DateUtil.isSameDate(newDrugOrder.effectiveStartDate, DateUtil.now());
            };

            var setEffectiveDates = function (newDrugOrder, existingDrugOrders) {
                newDrugOrder.scheduledDate = newDrugOrder.effectiveStartDate;
                existingDrugOrders.forEach(function (existingDrugOrder) {
                    if (DateUtil.isSameDate(existingDrugOrder.effectiveStartDate, newDrugOrder.effectiveStopDate) && !DateUtil.isSameDate(existingDrugOrder.effectiveStopDate, newDrugOrder.effectiveStartDate)) {
                        if (!newDrugOrder.previousOrderUuid || newDrugOrder.previousOrderDurationInDays === newDrugOrder.durationInDays) {
                            newDrugOrder.effectiveStopDate = DateUtil.subtractSeconds(existingDrugOrder.effectiveStartDate, 1);
                        }
                        if (newDrugOrder.previousOrderUuid || DateUtil.isSameDate(newDrugOrder.effectiveStartDate, newDrugOrder.encounterDate)) {
                            newDrugOrder.autoExpireDate = newDrugOrder.effectiveStopDate;
                        }
                    }
                    if (DateUtil.isSameDate(existingDrugOrder.effectiveStopDate, newDrugOrder.effectiveStartDate) && DateUtil.isSameDate(DateUtil.addSeconds(existingDrugOrder.effectiveStopDate, 1), newDrugOrder.effectiveStartDate)) { // compare date part only of datetime
                        if (!existingDrugOrder.uuid) {
                            existingDrugOrder.effectiveStopDate = DateUtil.subtractSeconds(existingDrugOrder.effectiveStopDate, 1);
                        }
                        newDrugOrder.effectiveStartDate = DateUtil.addSeconds(existingDrugOrder.effectiveStopDate, 1);
                    }
                });
                if (isEffectiveStartDateSameAsToday(newDrugOrder)) {
                    newDrugOrder.scheduledDate = null;
                }
            };

            $scope.closeDialog = function () {
                ngDialog.close();
            };

            $scope.refillConflictingDrug = function (drugOrder, alreadyActiveSimilarOrder) {
                $scope.popupActive = false;
                ngDialog.close();
                $scope.clearForm();
                $scope.$broadcast("event:refillDrugOrder", drugOrder, alreadyActiveSimilarOrder);
            };

            $scope.revise = function (drugOrder, index) {
                $scope.popupActive = false;
                ngDialog.close();
                if (drugOrder.uuid) {
                    $scope.$broadcast("event:reviseDrugOrder", drugOrder, $scope.consultation.activeAndScheduledDrugOrders);
                } else {
                    edit(drugOrder, index);
                }
            };

            $scope.toggleShowAdditionalInstructions = function (treatment) {
                treatment.showAdditionalInstructions = !treatment.showAdditionalInstructions;
            };

            $scope.toggleAsNeeded = function (treatment) {
                treatment.asNeeded = !treatment.asNeeded;
            };

            var edit = function (drugOrder, index) {
                clearHighlights();
                var treatment = drugOrder;
                markEitherVariableDrugOrUniformDrug(treatment);
                treatment.isBeingEdited = true;
                $scope.treatment = treatment.cloneForEdit(index, treatmentConfig);
                if ($scope.treatment.quantity === 0) {
                    $scope.treatment.quantity = null;
                    $scope.treatment.quantityEnteredManually = false;
                }
                selectDrugFromDropdown(treatment.drug);
            };

            $scope.$on("event:editDrugOrder", function (event, drugOrder, index) {
                edit(drugOrder, index);
            });

            $scope.$on("event:removeDrugOrder", function (event, index) {
                $scope.treatments.splice(index, 1);
            });

            $scope.incompleteDrugOrders = function () {
                var anyValuesFilled = $scope.treatment.drug || $scope.treatment.uniformDosingType.dose ||
                    $scope.treatment.uniformDosingType.frequency || $scope.treatment.variableDosingType.morningDose ||
                    $scope.treatment.variableDosingType.afternoonDose || $scope.treatment.variableDosingType.eveningDose ||
                    $scope.treatment.duration || $scope.treatment.quantity || $scope.treatment.isNonCodedDrug || $scope.treatment.drugNameDisplay;
                return (anyValuesFilled && $scope.addForm.$invalid);
            };
            $scope.unaddedDrugOrders = function () {
                return $scope.addForm.$valid;
            };

            var contextChange = function () {
                var errorMessages = Bahmni.Clinical.Constants.errorMessages;
                if (isSameDrugBeingDiscontinuedAndOrdered()) {
                    return { allow: false, errorMessage: $translate.instant(errorMessages.discontinuingAndOrderingSameDrug) };
                }
                if ($scope.incompleteDrugOrders()) {
                    $scope.formInvalid = true;
                    return { allow: false };
                }
                if ($scope.unaddedDrugOrders()) {
                    return { allow: false, errorMessage: $translate.instant(errorMessages.incompleteForm) };
                }
                return { allow: true };
            };

            var setIsNotBeingEdited = function (treatment) {
                treatment.isBeingEdited = false;
            };

            $scope.closeAlert = function (index) {
                $scope.newAlerts = $scope.newAlerts.filter(function (_alert, alertIndex) {
                    return alertIndex !== index;
                });
            };

            $scope.toggleAlertDetails = function (index) {
                $scope.newAlerts[index].showDetails =
                  !$scope.newAlerts[index].showDetails;
            };

            $scope.getDataResults = function (drugs) {
                var searchString = $scope.treatment.drugNameDisplay;
                var listOfDrugSynonyms = _.map(drugs, function (drug) {
                    return Bahmni.Clinical.DrugSearchResult.getAllMatchingSynonyms(drug, searchString);
                });
                var results = _.flatten(listOfDrugSynonyms);
                // Offer only drugs and supplies that are in Dagu (eAPTs). When the Dagu list
                // could not be loaded isDrugInDagu() is null and nothing is hidden.
                results = _.filter(results, function (item) {
                    return !(item && item.drug && drugCatalogService.isDrugInDagu(item.drug.uuid, item.drug.name) === false);
                });
                _.forEach(results, function (item) {
                    if (item && item.drug) {
                        var cls = drugCatalogService.getDrugClassification(item.drug.uuid, item.drug.name);
                        if (cls && cls.isRestricted) {
                            var tag = cls.restrictionTag || 'Physician Only';
                            if (item.label && item.label.indexOf('[' + tag + ']') === -1) {
                                item.label = '🔒 [' + tag + '] ' + item.label;
                            }
                        }
                        if (item.label) {
                            item.label = item.label.replace(/\s*\(N\/A\)\s*$/, '');
                        }
                        var stock = drugCatalogService.getDrugStock(item.drug.uuid);
                        if (stock) {
                            item.cssClass = 'dagu-stock-' + stock.status;
                            item.title = stock.status === 'in'
                                ? 'In stock in Dagu: ' + stock.quantity + (stock.unit ? ' ' + stock.unit : '')
                                : (stock.status === 'out' ? 'Stock out in Dagu' : 'In the Dagu list, not stocked yet');
                        }
                    }
                });
                return results;
            };

            (function () {
                var selectedItem;
                $scope.onSelect = function (item) {
                    if (item && item.drug) {
                        var drugUuid = item.drug.uuid;
                        var drugName = item.drug.name || (item.drug.concept && item.drug.concept.name && item.drug.concept.name.name) || '';
                        var isRestricted = drugCatalogService.isDrugRestricted(drugUuid, drugName);
                        var allowed = drugCatalogService.canUserPrescribe($rootScope.currentUser, drugUuid, drugName);

                        if (isRestricted && !allowed) {
                            var classification = drugCatalogService.getDrugClassification(drugUuid, drugName);
                            var subcat = (classification && classification.subcategory) ? ' (' + classification.subcategory + ')' : '';
                            var tag = (classification && classification.restrictionTag) ? classification.restrictionTag : 'Physician Only';
                            var alertMsg = "Unauthorized: \"" + drugName + "\" is a restricted medication (" + tag + subcat + "). Only authorized physicians can prescribe this drug.";

                            $timeout(function () {
                                if ($scope.treatment) {
                                    $scope.treatment.drugNameDisplay = '';
                                    delete $scope.treatment.drug;
                                }
                                $scope.clearForm();
                            }, 50);

                            messagingService.showMessage("error", alertMsg);

                            ngDialog.open({
                                template: '<div style="padding: 24px; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif; color: #1f2937;">' +
                                    '<div style="display: flex; align-items: center; gap: 14px; margin-bottom: 16px; border-bottom: 2px solid #fee2e2; padding-bottom: 12px;">' +
                                    '  <div style="background-color: #fee2e2; color: #dc2626; width: 44px; height: 44px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 22px; flex-shrink: 0;"><i class="fa fa-lock"></i></div>' +
                                    '  <div><h3 style="margin: 0; color: #b91c1c; font-size: 18px; font-weight: 700;">Prescription Authorization Required</h3><span style="font-size: 12px; color: #991b1b; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;">Restricted Medication Alert</span></div>' +
                                    '</div>' +
                                    '<p style="font-size: 14px; line-height: 1.6; margin-bottom: 16px; color: #374151;">' +
                                    '  You do not have permission to prescribe <strong style="color: #b91c1c;">' + drugName + '</strong>.<br/>' +
                                    '  This medication is restricted to: <span style="background: #fef2f2; color: #991b1b; padding: 2px 8px; border-radius: 4px; font-weight: 600; border: 1px solid #fecaca;"><i class="fa fa-shield"></i> ' + tag + '</span>' + subcat + '.' +
                                    '</p>' +
                                    '<div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 12px; margin-bottom: 20px; font-size: 13px; color: #92400e; border-radius: 4px;">' +
                                    '  <i class="fa fa-exclamation-triangle" style="margin-right: 6px;"></i> Hospital policy requires an authorized Physician / Doctor with the <code>' + drugCatalogService.RESTRICTED_PRIVILEGE + '</code> privilege to prescribe controlled substances and restricted pharmaceuticals.' +
                                    '</div>' +
                                    '<div style="text-align: right;">' +
                                    '  <button class="btn btn-primary" style="background-color: #dc2626; border-color: #b91c1c; padding: 8px 24px; font-weight: 600; border-radius: 6px;" ng-click="closeThisDialog()"><i class="fa fa-check" style="margin-right: 6px;"></i> OK, Understood</button>' +
                                    '</div>' +
                                    '</div>',
                                plain: true,
                                showClose: true,
                                closeByDocument: true,
                                closeByEscape: true,
                                className: 'ngdialog-theme-default'
                            });
                            return;
                        }
                    }
                    selectedItem = item;
                    $scope.onChange();
                };
                $scope.onAccept = function () {
                    $scope.treatment.acceptedItem = $scope.treatment.drugNameDisplay;
                    $scope.onChange();
                };

                $scope.onChange = function () {
                    if (selectedItem) {
                        $scope.treatment.isNonCodedDrug = false;
                        delete $scope.treatment.drugNonCoded;
                        $scope.treatment.changeDrug({
                            name: selectedItem.drug.name,
                            form: selectedItem.drug.dosageForm && selectedItem.drug.dosageForm.display,
                            uuid: selectedItem.drug.uuid,
                            drugReferenceMaps: selectedItem.drug.drugReferenceMaps
                        });
                        selectedItem = null;
                        return;
                    }
                    if ($scope.treatment.acceptedItem) {
                        $scope.treatment.isNonCodedDrug = !$scope.treatment.isNonCodedDrug;
                        $scope.treatment.drugNonCoded = $scope.treatment.acceptedItem;
                        delete $scope.treatment.drug;
                        delete $scope.treatment.acceptedItem;
                        return;
                    }
                    delete $scope.treatment.drug;
                    $scope.newAlerts = [];
                };
            })();

            $scope.clearForm = function () {
                $scope.treatment = newTreatment();
                $scope.formInvalid = false;
                clearHighlights();
                markVariable("startNewDrugEntry");
            };

            $scope.openActionLink = function (extension) {
                var url, location;
                locationService.getLoggedInLocation().then(function (response) {
                    location = response.name;
                    url = extension.url
                        .replace("{{patient_ref}}", $scope.patient.identifier)
                        .replace("{{location_ref}}", location);
                    $window.open(url, "_blank");
                });
            };

            $scope.toggleTabIndexWithinModal = function (event) {
                var buttonsToFocusOn = ["modal-revise-button", "modal-refill-button"];
                var focusedButton = event.target;
                focusedButton.tabIndex = 1;

                buttonsToFocusOn.splice(buttonsToFocusOn.indexOf(focusedButton.id), 1);
                var otherButton = buttonsToFocusOn[0];
                $("#" + otherButton)[0].tabIndex = 2;
            };

            $scope.toggleDrugOrderAttribute = function (orderAttribute) {
                orderAttribute.value = orderAttribute.value ? false : true;
            };
            contextChangeHandler.add(contextChange);

            var getActiveDrugOrders = function (activeDrugOrders) {
                var activeDrugOrdersList = activeDrugOrders || [];
                return activeDrugOrdersList.map(function (drugOrder) {
                    return DrugOrderViewModel.createFromContract(drugOrder, treatmentConfig);
                });
            };

            var removeOrder = function (removableOrder) {
                removableOrder.action = Bahmni.Clinical.Constants.orderActions.discontinue;
                removableOrder.previousOrderUuid = removableOrder.uuid;
                removableOrder.uuid = undefined;
                $scope.consultation.removableDrugs.push(removableOrder);
            };

            var saveTreatment = function () {
                var tabNames = Object.keys($scope.consultation.newlyAddedTabTreatments || {});
                var allTreatmentsAcrossTabs = _.flatten(_.map(tabNames, function (tabName) {
                    return $scope.consultation.newlyAddedTabTreatments[tabName].treatments;
                }));
                var orderSetTreatmentsAcrossTabs = _.flatten(_.map(tabNames, function (tabName) {
                    return $scope.consultation.newlyAddedTabTreatments[tabName].orderSetTreatments;
                }));
                var includedOrderSetTreatments = _.filter(orderSetTreatmentsAcrossTabs, function (treatment) {
                    return treatment.orderSetUuid ? treatment.include : true;
                });
                $scope.consultation.newlyAddedTreatments = allTreatmentsAcrossTabs.concat(includedOrderSetTreatments);
                if ($scope.consultation.discontinuedDrugs) {
                    $scope.consultation.discontinuedDrugs.forEach(function (discontinuedDrug) {
                        var removableOrder = _.find(activeDrugOrders, { uuid: discontinuedDrug.uuid });
                        if (discontinuedDrug) {
                            removableOrder.orderReasonText = discontinuedDrug.orderReasonText;
                            removableOrder.dateActivated = null;
                            removableOrder.scheduledDate = discontinuedDrug.dateStopped;
                            removableOrder.dateStopped = discontinuedDrug.dateStopped;

                            if (discontinuedDrug.orderReasonConcept && discontinuedDrug.orderReasonConcept.name) {
                                removableOrder.orderReasonConcept = {
                                    name: discontinuedDrug.orderReasonConcept.name.name,
                                    uuid: discontinuedDrug.orderReasonConcept.uuid
                                };
                            }
                        }
                        if (removableOrder) {
                            removeOrder(removableOrder);
                        }
                    });
                }
            };

            var putCalculatedDose = function (orderTemplate) {
                var visitUuid = treatmentConfig.orderSet.calculateDoseOnlyOnCurrentVisitValues ? $scope.activeVisit.uuid : undefined;
                var calculatedDose = orderSetService.getCalculatedDose(
                    $scope.patient.uuid,
                    orderTemplate.concept.name,
                    orderTemplate.dosingInstructions.dose,
                    orderTemplate.dosingInstructions.doseUnits,
                    $scope.newOrderSet.name,
                    orderTemplate.dosingInstructions.dosingRule,
                    visitUuid
                );
                if (calculatedDose.$$state.status == 0) $scope.isSearchDisabled = false;
                return calculatedDose.then(function (calculatedDosage) {
                    orderTemplate.dosingInstructions.dose = calculatedDosage.dose;
                    orderTemplate.dosingInstructions.doseUnits = calculatedDosage.doseUnit;
                    return orderTemplate;
                });
            };

            var deleteDrugIfEmpty = function (template) {
                if (_.isEmpty(template.drug)) {
                    delete template.drug; // _.isEmpty({}) is true.
                }
            };

            var setUpOrderSetTransactionalData = function (orderSetMember) {
                orderSetMember.orderTemplateMetaData = orderSetMember.orderTemplate;
                orderSetMember.orderTemplate = JSON.parse(orderSetMember.orderTemplate);
                orderSetMember.orderTemplate.concept = {
                    name: orderSetMember.concept.display,
                    uuid: orderSetMember.concept.uuid
                };
                deleteDrugIfEmpty(orderSetMember.orderTemplate);
            };
            var calculateDoseForTemplatesIn = function (orderSet) {
                $scope.newOrderSet.name = orderSet.name;
                var orderSetMemberTemplates = _.map(orderSet.orderSetMembers, 'orderTemplate');
                var promisesToCalculateDose = _.map(orderSetMemberTemplates, putCalculatedDose);
                var returnOrderSet = function () { return orderSet; };
                return $q.all(promisesToCalculateDose).then(returnOrderSet);
            };
            var createDrugOrderViewModel = function (orderTemplate) {
                orderTemplate.effectiveStartDate = $scope.newOrderSet.date;
                var drugOrder = Bahmni.Clinical.DrugOrder.create(orderTemplate);
                var drugOrderViewModel = Bahmni.Clinical.DrugOrderViewModel.createFromContract(drugOrder, treatmentConfig);
                drugOrderViewModel.instructions = orderTemplate.administrationInstructions;
                drugOrderViewModel.additionalInstructions = orderTemplate.additionalInstructions;
                drugOrderViewModel.isNewOrderSet = true;
                drugOrderViewModel.dosingInstructionType = Bahmni.Clinical.Constants.flexibleDosingInstructionsClass;
                drugOrderViewModel.quantity = drugOrderViewModel.quantity || 0;
                drugOrderViewModel.calculateDurationUnit();
                drugOrderViewModel.calculateQuantityAndUnit();
                drugOrderViewModel.calculateEffectiveStopDate();
                drugOrderViewModel.setUniformDoseFraction();
                return drugOrderViewModel;
            };

            var setSortWeightForOrderSetDrugs = function (orderSetDrugs) {
                _.each(orderSetDrugs, function (drugOrder, index) {
                    if (drugOrder.sortWeight !== undefined) {
                        drugOrder.sortWeight = drugOrder.sortWeight + orderSetDrugs.length;
                    } else {
                        drugOrder.sortWeight = index + 1;
                    }
                });
            };

            var createDrugOrdersAndGetConflicts = function (orderSet) {
                var conflictingDrugOrders = [];
                var orderSetMemberTemplates = _.map(orderSet.orderSetMembers, 'orderTemplate');
                _.each(orderSetMemberTemplates, function (orderTemplate) {
                    var drugOrderViewModel = createDrugOrderViewModel(orderTemplate);
                    drugOrderViewModel.orderSetUuid = orderSet.uuid;
                    var conflictingDrugOrder = getConflictingDrugOrder(drugOrderViewModel);
                    if (!conflictingDrugOrder) {
                        drugOrderViewModel.include = true;
                    } else {
                        conflictingDrugOrders.push(conflictingDrugOrder);
                    }
                    $scope.orderSetTreatments.push(drugOrderViewModel);
                });
                setSortWeightForOrderSetDrugs($scope.orderSetTreatments);
                return conflictingDrugOrders;
            };
            var showConflictMessageIfAny = function (conflictingDrugOrders) {
                if (_.isEmpty(conflictingDrugOrders)) {
                    return;
                }
                _.each($scope.orderSetTreatments, function (orderSetDrugOrder) {
                    orderSetDrugOrder.include = false;
                });
                ngDialog.open({
                    template: 'consultation/views/treatmentSections/conflictingOrderSet.html',
                    data: { 'conflictingDrugOrders': conflictingDrugOrders }
                });
                $scope.popupActive = true;
            };
            $scope.addOrderSet = function (orderSet) {
                $scope.isSearchDisabled = true;
                scrollTop();
                var setUpNewOrderSet = function () {
                    $scope.newOrderSet.name = orderSet.name;
                    $scope.newOrderSet.uuid = orderSet.uuid;
                    $scope.isSearchDisabled = true;
                };
                calculateDoseForTemplatesIn(orderSet)
                    .then(createDrugOrdersAndGetConflicts)
                    .then(showConflictMessageIfAny)
                    .then(setUpNewOrderSet)
                    .then(getAlerts);
            };

            $scope.removeOrderSet = function () {
                $scope.isSearchDisabled = false;
                delete $scope.newOrderSet.name;
                delete $scope.newOrderSet.uuid;
                $scope.orderSetTreatments.splice(0, $scope.orderSetTreatments.length);
            };

            $scope.$on("event:includeOrderSetDrugOrder", function (event, drugOrder) {
                var conflictingDrugOrder = getConflictingDrugOrder(drugOrder);
                if (conflictingDrugOrder) {
                    drugOrder.include = false;
                    ngDialog.open({
                        template: 'consultation/views/treatmentSections/conflictingOrderSet.html',
                        data: { 'conflictingDrugOrders': [conflictingDrugOrder] }
                    });
                    $scope.popupActive = true;
                }
            });

            $scope.consultation.preSaveHandler.register("drugOrderSaveHandlerKey", saveTreatment);

            var mergeActiveAndScheduledWithDiscontinuedOrders = function () {
                _.each($scope.consultation.discontinuedDrugs, function (discontinuedDrug) {
                    _.remove($scope.consultation.activeAndScheduledDrugOrders, { 'uuid': discontinuedDrug.uuid });
                    $scope.consultation.activeAndScheduledDrugOrders.push(discontinuedDrug);
                });
            };

            var showRulesInMedication = function (medicationConfig) {
                $scope.showRulesInMedication = false;
                if (medicationConfig !== 'undefined' && medicationConfig.tabConfig !== 'undefined' && medicationConfig.tabConfig.allMedicationTabConfig
                    !== 'undefined' && medicationConfig.tabConfig.allMedicationTabConfig.orderSet !== 'undefined') {
                    if (medicationConfig.tabConfig.allMedicationTabConfig.orderSet.showRulesInMedication) {
                        $scope.showRulesInMedication = true;
                    }
                }
            };

            $scope.$watch('treatment.route', function (newValue, oldValue) {
                if (newValue !== oldValue) {
                    $scope.checkForContinuousMedication(newValue);
                }
            });

            $scope.$watch('treatment.quantity', function (newValue) {
                if (newValue === 0 && $scope.isContinuousMedication && !$scope.treatment.uniformDosingType.frequency) {
                    $scope.treatment.quantity = null;
                }
            });

            $scope.checkForContinuousMedication = function (route) {
                $scope.isContinuousMedication = $scope.continuousMedicationRoutes.includes(route);
            };

            var setContinuousMedicationRoutes = function (medicationConfig) {
                $scope.continuousMedicationRoutes = [];
                if (medicationConfig && medicationConfig.tabConfig && medicationConfig.tabConfig.allMedicationTabConfig
                    && medicationConfig.tabConfig.allMedicationTabConfig.inputOptionsConfig) {
                    $scope.continuousMedicationRoutes = medicationConfig.tabConfig.allMedicationTabConfig.inputOptionsConfig.continuousMedicationRoutes || [];
                }
            };

            $scope.verifyAdd = function (treatment) {
                if (treatment && treatment.drug) {
                    var tUuid = treatment.drug.uuid;
                    var tName = treatment.drug.name;
                    if (drugCatalogService.isDrugRestricted(tUuid, tName) && !drugCatalogService.canUserPrescribe($rootScope.currentUser, tUuid, tName)) {
                        messagingService.showMessage("error", "Unauthorized: Cannot add restricted medication \"" + tName + "\". Physician privilege required.");
                        return false;
                    }
                }
                if (!$scope.addTreatmentWithPatientWeight.hasOwnProperty('duration') && !$scope.addTreatmentWithDiagnosis.hasOwnProperty('order')) {
                    return $scope.addForm.$valid && $scope.calculateDose(treatment);
                } else {
                    var patientWeightError = false;
                    var diagnosisError = false;
                    if ($scope.addTreatmentWithPatientWeight && $scope.addTreatmentWithPatientWeight.hasOwnProperty('duration')) {
                        if ($scope.obs.length == 0 || (($scope.currentEpoch - $scope.obs[0].observationDateTime) / 1000 > $scope.addTreatmentWithPatientWeight.duration)) {
                            patientWeightError = true;
                        }
                    }
                    if ($scope.addTreatmentWithDiagnosis && $scope.addTreatmentWithDiagnosis.hasOwnProperty('order')) {
                        if ($scope.confirmedDiagnoses.length == 0) {
                            diagnosisError = true;
                        }
                    }
                    if (patientWeightError && diagnosisError) {
                        messagingService.showMessage("error", $translate.instant("PATIENT_WEIGHT_AND_DIAGNOSIS_ERROR"));
                        $scope.clearForm();
                        return false;
                    } else if (patientWeightError) {
                        messagingService.showMessage("error", $translate.instant("ENTER_PATIENT_WEIGHT_ERROR"));
                        $scope.clearForm();
                        return false;
                    } else if (diagnosisError) {
                        messagingService.showMessage("error", $translate.instant("ENTER_DIAGNOSIS_ERROR"));
                        $scope.clearForm();
                        return false;
                    } else {
                        $scope.addToNewTreatment = true;
                        return $scope.addForm.$valid && $scope.calculateDose(treatment);
                    }
                }
            };

            var init = function () {
                drugCatalogService.loadCatalogConfig();
                $scope.consultation.removableDrugs = $scope.consultation.removableDrugs || [];
                $scope.consultation.discontinuedDrugs = $scope.consultation.discontinuedDrugs || [];
                $scope.consultation.drugOrdersWithUpdatedOrderAttributes = $scope.consultation.drugOrdersWithUpdatedOrderAttributes || {};
                $scope.consultation.activeAndScheduledDrugOrders = getActiveDrugOrders(activeDrugOrders);

                mergeActiveAndScheduledWithDiscontinuedOrders();

                $scope.treatmentConfig = treatmentConfig;// $scope.treatmentConfig used only in UI
                var medicationConfig = appService.getAppDescriptor().getConfigForPage('medication') || {};
                $scope.addTreatmentWithPatientWeight = appService.getAppDescriptor().getConfigValue('addTreatmentWithPatientWeight') || {};
                $scope.addTreatmentWithDiagnosis = appService.getAppDescriptor().getConfigValue('addTreatmentWithDiagnosis') || {};
                if ($scope.addTreatmentWithPatientWeight.hasOwnProperty('duration')) {
                    observationsService.fetch($scope.patient.uuid, $scope.addTreatmentWithPatientWeight.conceptNames, null, 10, null, null, null, null).then(function (response) {
                        $scope.currentEpoch = Math.floor(new Date().getTime() / 1000) * 1000;
                        $scope.obs = response.data;
                    });
                }
                if ($scope.addTreatmentWithDiagnosis.hasOwnProperty('order')) {
                    diagnosisService.getPatientDiagnosis($scope.patient.uuid).then(function (response) {
                        $scope.currentEpoch = Math.floor(new Date().getTime() / 1000) * 1000;
                        $scope.confirmedDiagnoses = response.data.filter(function (diagnosis) {
                            return diagnosis.order === $scope.addTreatmentWithDiagnosis.order && diagnosis.diagnosisStatusConcept === null;
                        });
                    });
                }
                $scope.addToNewTreatment = true;
                showRulesInMedication(medicationConfig);
                setContinuousMedicationRoutes(medicationConfig);
            };
            init();
        }]);
