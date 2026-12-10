'use strict';

angular.module('bahmni.clinical')
    .controller('DispositionController', ['$scope', '$state', '$q', '$http', '$location', 'providerService', 'patientService', 'visitService', 'dispositionService', 'appService', 'messagingService', 'retrospectiveEntryService', 'spinner', '$rootScope', '$translate', async function ($scope, $state, $q, $http, $location, providerService, patientService, visitService, dispositionService, appService, messagingService, retrospectiveEntryService, spinner, $rootScope, $translate) {
        var consultation = $scope.consultation;
        var allDispositions = [];
        var wards = null;
        var visitTypes = null;
        var patientPromise = null;
        var initSecondaryData = _.once(function () {
            wards = $http.get(Bahmni.Common.Constants.admissionLocationUrl);
            visitTypes = $http.get(Bahmni.Common.Constants.visitTypeUrl, { cache: true });
            patientPromise = patientService.getPatient($scope.patientUuid);
            Promise.all([
                getFemaleOnlyVisitTypes().then(response => {
                    $scope.femaleOnlyVisitTypes = Array.isArray(response.data) ? response.data : [];
                    $scope.femaleVisitTypeNames = $scope.femaleOnlyVisitTypes.map(type => type.name);
                }),
                getPediOnlyVisitTypes().then(response => {
                    $scope.pediOnlyVisitTypes = Array.isArray(response.data) ? response.data : [];
                    $scope.pediVisitTypeNames = $scope.pediOnlyVisitTypes.map(type => type.name);
                }),
                patientPromise.then(response => {
                    $scope.patient = response.data;
                }),
                visitTypes,
            ]).then(() => {
                loadAllWards();
            });
            $scope.provider();
        });

        $scope.patient = {};
        $scope.wards = [];
        $scope.visitTypes = [];
        $scope.femaleOnlyVisitTypes = [];
        $scope.femaleVisitTypeNames = [];
        $scope.pediOnlyVisitTypes = [];
        $scope.pediVisitTypeNames = [];

        function extractPatientUUID() {
            const fragmentIdentifier = window.location.hash.replace(/^#/, '');
            const match = fragmentIdentifier.match(/\/patient\/([^/]+)\//);
            return match?.[1];
        }

        $scope.patientUuid = extractPatientUUID();

        var getFemaleOnlyVisitTypes = function () {
            var params = {
                q: "emrapi.visitTypes.femaleOnlyVisitTypes"
            }
            return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                method: "GET",
                params: params,
                withCredentials: true
            });
        };

        var getPediOnlyVisitTypes = function () {
            var params = {
                q: "emrapi.visitTypes.pediOnlyVisitTypes"
            }
            return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                method: "GET",
                params: params,
                withCredentials: true
            });
        };

        var loadAllWards = function () {
            return wards.then(function (response) {
                var wardList = response.data || response;
                var results = (wardList && wardList.results) || [];
                var exist = $scope.patient && $scope.patient.person;
                var femaleNames = $scope.femaleVisitTypeNames || [];
                var pediNames = $scope.pediVisitTypeNames || [];
                if (exist && $scope.patient.person.age <= 18 && $scope.patient.person.gender === 'M') {
                    $scope.wards = results
                        .filter(e => e.ward && !femaleNames.includes(e.ward.name))
                        .map(e => e.ward.name);
                } else if (exist && $scope.patient.person.age > 18 && $scope.patient.person.gender === 'M') {
                    $scope.wards = results
                        .filter(e => e.ward && !femaleNames.includes(e.ward.name) && !pediNames.includes(e.ward.name))
                        .map(e => e.ward.name);
                } else if (exist && $scope.patient.person.age > 18 && $scope.patient.person.gender === 'F') {
                    $scope.wards = results
                        .filter(e => e.ward && !pediNames.includes(e.ward.name))
                        .map(e => e.ward.name);
                } else {
                    $scope.wards = results.map(e => (e.ward && e.ward.name) || e.name || '');
                }
            }).catch(function (err) {
                console.error("Failed to load admission locations/wards:", err);
                $scope.wards = [];
            });
        };

        $scope.specialities = [];
        $scope.allDoctors = [];
        $scope.specialistProviders = [];
        $scope.residentProviders = [];
        $scope.currentDoctors = [];

        $scope.provider = function () {
            if ($rootScope._cachedDispSpecialities && $rootScope._cachedDispProviders) {
                $scope.specialities = $rootScope._cachedDispSpecialities;
                $scope.allDoctors = $rootScope._cachedDispProviders.allDoctors;
                $scope.specialistProviders = $rootScope._cachedDispProviders.specialistProviders;
                $scope.residentProviders = $rootScope._cachedDispProviders.residentProviders;
                $scope.currentDoctors = $scope.allDoctors;
                return;
            }
            var specPromise = $http.get('/openmrs/ws/rest/v1/speciality/all', { cache: true, withCredentials: true }).then(function (resp) {
                var list = Array.isArray(resp.data) ? resp.data : (resp.data && resp.data.results) || [];
                var names = list.map(function (s) { return s.name; }).filter(Boolean);
                if (names.length > 0) {
                    $scope.specialities = names;
                    $rootScope._cachedDispSpecialities = names;
                }
            }).catch(function () {});

            var params = { limit: 1000, v: "custom:(display,person:(uuid,display),uuid,retired,attributes:(attributeType:(display),value,voided))" };
            var provPromise = $http.get('/openmrs/ws/rest/v1/provider', { cache: true, params: params, withCredentials: true }).then(function (response) {
                var results = (response.data && response.data.results) || [];
                var configured = results.filter(function (p) {
                    if (p.retired) return false;
                    var attrs = p.attributes || [];
                    var isAvail = attrs.some(function (a) {
                        return !a.voided && a.attributeType && a.attributeType.display === 'Available for appointments' && (a.value === true || a.value === 'true');
                    });
                    var hasSpec = attrs.some(function (a) {
                        return !a.voided && a.attributeType && a.attributeType.display === 'Speciality' && a.value;
                    });
                    return isAvail || hasSpec;
                }).map(function (p) {
                    var attrs = p.attributes || [];
                    var specs = attrs.filter(function (a) {
                        return !a.voided && a.attributeType && a.attributeType.display === 'Speciality' && a.value;
                    }).map(function (a) { return String(a.value); });
                    var pTypeAttr = attrs.find(function (a) {
                        return !a.voided && a.attributeType && a.attributeType.display === 'practitioner_type' && a.value;
                    });
                    return {
                        uuid: p.uuid,
                        user_id: p.uuid,
                        FullName: (p.person && p.person.display) || p.display || 'Provider',
                        specialities: specs,
                        practitionerType: pTypeAttr ? String(pTypeAttr.value) : ''
                    };
                });

                $scope.allDoctors = configured;
                $scope.specialistProviders = configured.filter(function (d) {
                    return !d.practitionerType || d.practitionerType.toLowerCase().indexOf('specialist') !== -1;
                });
                $scope.residentProviders = configured.filter(function (d) {
                    return !d.practitionerType || d.practitionerType.toLowerCase().indexOf('resident') !== -1;
                });
                $scope.currentDoctors = $scope.allDoctors;
                $rootScope._cachedDispProviders = {
                    allDoctors: $scope.allDoctors,
                    specialistProviders: $scope.specialistProviders,
                    residentProviders: $scope.residentProviders
                };
                if (typeof buildSeniorPhysiciansList === 'function') {
                    buildSeniorPhysiciansList();
                }
            }).catch(function () {});

            return Promise.all([specPromise, provPromise]);
        };

        $scope.selectedProvider = function (selectedSpecialty) {
            $scope.selectedSpecialty = selectedSpecialty;
            var pool = $scope.allDoctors || [];
            if ($scope.specialist === true) {
                pool = $scope.specialistProviders;
            } else if ($scope.resident === true) {
                pool = $scope.residentProviders;
            }
            if (selectedSpecialty) {
                $scope.currentDoctors = pool.filter(function (doc) {
                    return doc.specialities && doc.specialities.indexOf(selectedSpecialty) !== -1;
                });
            } else {
                $scope.currentDoctors = pool;
            }
        };

        var getReferalHospitalAndDurationUniteConcepts = function () {
            return dispositionService.getDurationUniteConcept().then(function (response) {
                if (response.data.results.length > 0 && response.data.results[0].answers.length > 0) {
                    $scope.durationUniteConcepts = response.data.results[0].answers.map((e) => e.name.name);
                } else {
                    $scope.durationUniteConcepts = ['Hour', 'Day'];
                }
            }).catch(function () {
                $scope.durationUniteConcepts = ['Hour', 'Day'];
            });
        };
        getReferalHospitalAndDurationUniteConcepts();

        var visitType = visitService.getVisitType();

        visitType.then(function (data) {
            var results = (data && data.data && data.data.results) || (data && data.results) || [];
            var exist = $scope.patient && $scope.patient.person;
            var femaleNames = $scope.femaleVisitTypeNames || [];
            var pediNames = $scope.pediVisitTypeNames || [];
            if (exist && $scope.patient.person.age <= 18 && $scope.patient.person.gender === 'M') {
                $scope.visitType = results
                    .filter(e => !femaleNames.includes(e.display));
            } else if (exist && $scope.patient.person.age > 18 && $scope.patient.person.gender === 'M') {
                $scope.visitType = results
                    .filter(e => !femaleNames.includes(e.display) && !pediNames.includes(e.display));
            } else if (exist && $scope.patient.person.age > 18 && $scope.patient.person.gender === 'F') {
                $scope.visitType = results
                    .filter(e => !pediNames.includes(e.display));
            } else {
                $scope.visitType = results;
            }
        }).catch(function (err) {
            console.error("Failed to load visit types for disposition:", err);
            $scope.visitType = [];
        });

        var getLinkageUuid = function () {
            var params = {
                q: "bahmni.sqlGet.linkageUuid"
            };
            return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                method: "GET",
                params: params,
                withCredentials: true
            });
        };

        var getLinkageLocationUuid = function (vt_name) {
            var params = {
                q: "emrapi.getCorrespondigLocationId",
                vt_name: vt_name
            };
            return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                method: "GET",
                params: params,
                withCredentials: true
            });
        };

        $scope.link = function (selectedVisitType) {
            var selectedVisit = _.filter($scope.visitType, function (vt) {
                return vt.display === selectedVisitType;
            });

            if (selectedVisit.length > 0) {
                let visitLocationUuid;
                getLinkageLocationUuid(selectedVisit[0].display).then(function (response) {
                    visitLocationUuid = response.data[0].uuid;
                    getLinkageUuid().then(function (r) {
                        getAllActiveVisits($scope.patient.uuid).then(function (visits) {
                            var visitUuids = [];
                            if (visits && visits.length > 0) {
                                visits.forEach(function (visit) {
                                    if (visit && visit.uuid && visitUuids.indexOf(visit.uuid) === -1) {
                                        visitUuids.push(visit.uuid);
                                    }
                                });
                            }
                            if ($scope.$parent.activeVisit && $scope.$parent.activeVisit.uuid && visitUuids.indexOf($scope.$parent.activeVisit.uuid) === -1) {
                                visitUuids.push($scope.$parent.activeVisit.uuid);
                            }
                            // Preserve active or pending admission visits so patients are not stranded before bed admission completes.
                            var isVisitLockedForAdmission = function (vUuid) {
                                return visitService.getVisitSummary(vUuid).then(function (vResp) {
                                    var s = vResp && vResp.data;
                                    if (!s || s.dischargeDetails) {
                                        return false;
                                    }
                                    if (s.admissionDetails) {
                                        return true;
                                    }
                                    return dispositionService.getDispositionByVisit(vUuid).then(function (dResp) {
                                        var disps = (dResp && dResp.data) || [];
                                        return _.some(disps, function (d) {
                                            return d.code === 'ADMIT' || d.code === 'EMERGENCY_KEEP' ||
                                                d.conceptName === 'Admit Patient' || d.preferredName === 'Admit Patient' ||
                                                d.conceptName === 'Emergency keep' || d.preferredName === 'Emergency keep';
                                        });
                                    }).catch(function () { return false; });
                                }).catch(function () { return false; });
                            };
                            var closePromises = visitUuids.map(function (vUuid) {
                                return isVisitLockedForAdmission(vUuid).then(function (locked) {
                                    if (locked) {
                                        return null;
                                    }
                                    return visitService.endVisit(vUuid).catch(function () { return null; });
                                });
                            });
                            $q.all(closePromises).finally(function () {
                                var intendedVisitDetail = { patient: $scope.patient.uuid, visitType: selectedVisit[0].uuid, location: visitLocationUuid, attributes: [{ value: selectedVisit[0].uuid, attributeType: r.data[0].uuid }] };
                                visitService.createVisit(intendedVisitDetail).then(function () {
                                    messagingService.showMessage('info', 'Patient linkage is completed successfully.');
                                });
                            });
                        });
                    })
                })

            }
            else {
                messagingService.showMessage('info', 'patient linkage is not successed.');
            }

        }

        var getAllActiveVisits = async function (patient_uuid) {
            var params = new URLSearchParams({
                q: "emrapi.getAllActiveVisits",
                patient_uuid: patient_uuid
            });

            try {
                const response = await fetch('/openmrs/ws/rest/v1/bahmnicore/sql?' + params, {
                    method: "GET",
                    credentials: "include" // Similar to withCredentials: true in $http
                });
                if (!response.ok) {
                    throw new Error('Network response was not ok ' + response.statusText);
                }
                const data = await response.json();
                return data;
            } catch (error) {
                console.error('Error fetching patient admission data:', error);
                throw error;
            }
        };

        $scope.closeVisit = function () {
            getAllActiveVisits($scope.patient.uuid).then(function(visits) {
                if (visits && visits.length > 0) {
                    visits.forEach(function (visit) {
                        $q.all([
                            visitService.getVisitSummary(visit.uuid).catch(function () { return null; }),
                            dispositionService.getDispositionByVisit(visit.uuid).catch(function () { return null; })
                        ]).then(function (res) {
                            var s = res[0] && res[0].data;
                            var disps = (res[1] && res[1].data) || [];
                            var hasPendingOrActiveAdmission = s && !s.dischargeDetails && (
                                s.admissionDetails ||
                                _.some(disps, function (d) {
                                    return d.code === 'ADMIT' || d.code === 'EMERGENCY_KEEP' ||
                                        d.conceptName === 'Admit Patient' || d.preferredName === 'Admit Patient' ||
                                        d.conceptName === 'Emergency keep' || d.preferredName === 'Emergency keep';
                                })
                            );
                            if (hasPendingOrActiveAdmission) {
                                messagingService.showMessage('error', 'Cannot close visit while patient has a pending or active admission.');
                                return;
                            }
                            visitService.endVisit(visit.uuid);
                            messagingService.showMessage('info', 'Patient current visit is closed successfully.');
                        });
                    });
                }
            });
        };

        $scope.uncheckExceptSpecialist = function (specialist) {
            if (specialist) {
                $scope.senior = false;
                $scope.resident = false;
                $scope.gp = false;
                $scope.specialist = true;
            };
            suggestedProviders();
            getSpecialty();
        };
        $scope.uncheckExceptResident = function (resident) {
            if (resident) {
                $scope.specialist = false;
                $scope.senior = false;
                $scope.gp = false;
                $scope.intern = false;
            };
            suggestedProviders();
            getSpecialty();
        };
        $scope.providerLinkage = function (physicians) {
            if (physicians) {
                $scope.opds = false;
                $scope.linkageVisitType.value = ""
            };
        };
        $scope.opdLinkage = function (opds) {
            if (opds) {
                $scope.physicians = false;
                $scope.specialty.value = "";
                $scope.suggestedProvider.value = "";
                $scope.specialist = false;
                $scope.resident = false;
            };
        };
        $scope.showDispositionTypeInfo = function () {
            $scope.dispositionTypeInfo = !$scope.dispositionTypeInfo;
        };

        var getPreviousDispositionNote = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.dispositionNoteConceptUuid;
                });
            }
        };

        var getPreviousRefers = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.refersConceptUuid;
                });
            }
        };

        var getPreviousDurationOfStay = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.durationOfStayConceptUuid;
                });
            }
        };

        var getPreviousDurationOfStayUnite = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.durationOfStayUniteConceptUuid;
                });
            }
        };

        var getPreviousAdmissionWard = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.admissionWardConceptUuid;
                });
            }
        };


        var getPreviousLinkageVisitType = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.linkageVisitTypeConceptUuid;
                });
            }
        };

        var getPreviousSignature = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.signatureConceptUuid;
                });
            }
        };

        var getPreviousSpecialty = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.specialtyConceptUuid;
                });
            }
        };

        var getPreviousSuggestedProvider = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.suggestedProviderConceptUuid;
                });
            }
        };

        var getPreviousReasonForReferral = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.reasonForReferralConceptUuid;
                });
            }
        };

        var getPreviousClinicalHistory = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.clinicalHistoryConceptUuid;
                });
            }
        };

        var getPreviousTreatmentProvided = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.treatmentProvidedConceptUuid;
                });
            }
        };

        var getDispositionNotes = function () {
            var previousDispositionNotes = getPreviousDispositionNote();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousDispositionNotes) || { concept: { uuid: $scope.dispositionNoteConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.dispositionNoteConceptUuid } };
            }
        };

        var getRefers = function () {
            var previousRefers = getPreviousRefers();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousRefers) || { concept: { uuid: $scope.refersConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.refersConceptUuid } };
            }
        };

        var getReasonForReferral = function () {
            var previousReasonForReferral = getPreviousReasonForReferral();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousReasonForReferral) || { concept: { uuid: $scope.reasonForReferralConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.reasonForReferralConceptUuid } };
            }
        };

        var getClinicalHistory = function () {
            var previousClinicalHistory = getPreviousClinicalHistory();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousClinicalHistory) || { concept: { uuid: $scope.clinicalHistoryConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.clinicalHistoryConceptUuid } };
            }
        };

        var getTreatmentProvided = function () {
            var previousTreatmentProvided = getPreviousTreatmentProvided();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousTreatmentProvided) || { concept: { uuid: $scope.treatmentProvidedConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.treatmentProvidedConceptUuid } };
            }
        };

        var getPreviousReferralDepartment = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralDepartmentConceptUuid;
                });
            }
        };
        var getReferralDepartment = function () {
            var prev = getPreviousReferralDepartment();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralDepartmentConceptUuid } };
            }
            return { concept: { uuid: $scope.referralDepartmentConceptUuid } };
        };

        var getPreviousPatientCondition = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.patientConditionConceptUuid;
                });
            }
        };
        var getPatientCondition = function () {
            var prev = getPreviousPatientCondition();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.patientConditionConceptUuid } };
            }
            return { concept: { uuid: $scope.patientConditionConceptUuid } };
        };

        var getPreviousChiefComplaint = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.chiefComplaintConceptUuid;
                });
            }
        };
        var getChiefComplaint = function () {
            var prev = getPreviousChiefComplaint();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.chiefComplaintConceptUuid } };
            }
            return { concept: { uuid: $scope.chiefComplaintConceptUuid } };
        };

        var getPreviousHistoryOfPresentIllness = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.historyOfPresentIllnessConceptUuid;
                });
            }
        };
        var getHistoryOfPresentIllness = function () {
            var prev = getPreviousHistoryOfPresentIllness();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.historyOfPresentIllnessConceptUuid } };
            }
            return { concept: { uuid: $scope.historyOfPresentIllnessConceptUuid } };
        };

        var getPreviousSystolicBP = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.systolicBPConceptUuid;
                });
            }
        };
        var getSystolicBP = function () {
            var prev = getPreviousSystolicBP();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.systolicBPConceptUuid } };
            }
            return { concept: { uuid: $scope.systolicBPConceptUuid } };
        };

        var getPreviousDiastolicBP = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.diastolicBPConceptUuid;
                });
            }
        };
        var getDiastolicBP = function () {
            var prev = getPreviousDiastolicBP();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.diastolicBPConceptUuid } };
            }
            return { concept: { uuid: $scope.diastolicBPConceptUuid } };
        };

        var getPreviousPulseRate = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.pulseRateConceptUuid;
                });
            }
        };
        var getPulseRate = function () {
            var prev = getPreviousPulseRate();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.pulseRateConceptUuid } };
            }
            return { concept: { uuid: $scope.pulseRateConceptUuid } };
        };

        var getPreviousRespiratoryRate = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.respiratoryRateConceptUuid;
                });
            }
        };
        var getRespiratoryRate = function () {
            var prev = getPreviousRespiratoryRate();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.respiratoryRateConceptUuid } };
            }
            return { concept: { uuid: $scope.respiratoryRateConceptUuid } };
        };

        var getPreviousBodyTemperature = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.bodyTemperatureConceptUuid;
                });
            }
        };
        var getBodyTemperature = function () {
            var prev = getPreviousBodyTemperature();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.bodyTemperatureConceptUuid } };
            }
            return { concept: { uuid: $scope.bodyTemperatureConceptUuid } };
        };

        var getPreviousOxygenSaturation = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.oxygenSaturationConceptUuid;
                });
            }
        };
        var getOxygenSaturation = function () {
            var prev = getPreviousOxygenSaturation();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.oxygenSaturationConceptUuid } };
            }
            return { concept: { uuid: $scope.oxygenSaturationConceptUuid } };
        };

        var getPreviousOnOxygen = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.onOxygenConceptUuid;
                });
            }
        };
        var getOnOxygen = function () {
            var prev = getPreviousOnOxygen();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.onOxygenConceptUuid } };
            }
            return { concept: { uuid: $scope.onOxygenConceptUuid } };
        };

        var getPreviousLabResult = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.labResultConceptUuid;
                });
            }
        };
        var getLabResult = function () {
            var prev = getPreviousLabResult();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.labResultConceptUuid } };
            }
            return { concept: { uuid: $scope.labResultConceptUuid } };
        };

        var getPreviousReferralDiagnosis = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralDiagnosisConceptUuid;
                });
            }
        };
        var getReferralDiagnosis = function () {
            var prev = getPreviousReferralDiagnosis();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralDiagnosisConceptUuid } };
            }
            return { concept: { uuid: $scope.referralDiagnosisConceptUuid } };
        };

        var getPreviousNeedAmbulance = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.needAmbulanceConceptUuid;
                });
            }
        };
        var getNeedAmbulance = function () {
            var prev = getPreviousNeedAmbulance();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.needAmbulanceConceptUuid } };
            }
            return { concept: { uuid: $scope.needAmbulanceConceptUuid } };
        };

        var getPreviousNeedEscorting = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.needEscortingConceptUuid;
                });
            }
        };
        var getNeedEscorting = function () {
            var prev = getPreviousNeedEscorting();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.needEscortingConceptUuid } };
            }
            return { concept: { uuid: $scope.needEscortingConceptUuid } };
        };

        var getPreviousReferralApprovedBy = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralApprovedByConceptUuid;
                });
            }
        };
        var getReferralApprovedBy = function () {
            var prev = getPreviousReferralApprovedBy();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralApprovedByConceptUuid } };
            }
            return { concept: { uuid: $scope.referralApprovedByConceptUuid } };
        };

        var getPreviousReferralSeniorPhysicianSpecialty = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralSeniorPhysicianSpecialtyConceptUuid;
                });
            }
        };
        var getReferralSeniorPhysicianSpecialty = function () {
            var prev = getPreviousReferralSeniorPhysicianSpecialty();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralSeniorPhysicianSpecialtyConceptUuid } };
            }
            return { concept: { uuid: $scope.referralSeniorPhysicianSpecialtyConceptUuid } };
        };

        var getPreviousReferralApprovalMethod = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralApprovalMethodConceptUuid;
                });
            }
        };
        var getReferralApprovalMethod = function () {
            var prev = getPreviousReferralApprovalMethod();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralApprovalMethodConceptUuid } };
            }
            return { concept: { uuid: $scope.referralApprovalMethodConceptUuid } };
        };

        var getPreviousReferralApprovalDateTime = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralApprovalDateTimeConceptUuid;
                });
            }
        };
        var getReferralApprovalDateTime = function () {
            var prev = getPreviousReferralApprovalDateTime();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralApprovalDateTimeConceptUuid } };
            }
            return { concept: { uuid: $scope.referralApprovalDateTimeConceptUuid } };
        };

        var getPreviousReferralApprovalNotes = function () {
            if (consultation.disposition && (!consultation.disposition.voided)) {
                return _.find(consultation.disposition.additionalObs, function (obs) {
                    return obs.concept.uuid === $scope.referralApprovalNotesConceptUuid;
                });
            }
        };
        var getReferralApprovalNotes = function () {
            var prev = getPreviousReferralApprovalNotes();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(prev) || { concept: { uuid: $scope.referralApprovalNotesConceptUuid } };
            }
            return { concept: { uuid: $scope.referralApprovalNotesConceptUuid } };
        };

        $scope.seniorPhysiciansList = [];
        var buildSeniorPhysiciansList = function () {
            if (!$scope.allDoctors || $scope.allDoctors.length === 0) return;
            var list = [];
            var seen = {};
            for (var i = 0; i < $scope.allDoctors.length; i++) {
                var doc = $scope.allDoctors[i];
                var fn = doc.FullName || (doc.person && doc.person.display) || doc.name || '';
                if (fn && !seen[fn.toLowerCase()]) {
                    seen[fn.toLowerCase()] = true;
                    list.push({
                        fullName: fn,
                        specialty: doc.role || 'Senior Physician'
                    });
                }
            }
            $scope.seniorPhysiciansList = list;
        };

        $scope.onSeniorPhysicianSelected = function () {
            if (!$scope.referralApprovedBy || !$scope.referralApprovedBy.value) return;
            var valLower = $scope.referralApprovedBy.value.trim().toLowerCase();
            for (var i = 0; i < $scope.seniorPhysiciansList.length; i++) {
                if ($scope.seniorPhysiciansList[i].fullName.toLowerCase() === valLower) {
                    if ((!$scope.referralSeniorPhysicianSpecialty || !$scope.referralSeniorPhysicianSpecialty.value) &&
                        $scope.seniorPhysiciansList[i].specialty && $scope.seniorPhysiciansList[i].specialty !== 'Senior Physician') {
                        $scope.referralSeniorPhysicianSpecialty.value = $scope.seniorPhysiciansList[i].specialty;
                    }
                    break;
                }
            }
        };

        var toEthiopianDateTime = function (d) {
            if (!d) return '';
            var gy = d.getFullYear();
            var gm = d.getMonth() + 1;
            var gd = d.getDate();
            var monthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
            var isGregLeap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
            if (isGregLeap) monthDays[1] = 29;
            var ethNewYearDay = isGregLeap ? 12 : 11;
            var ethYear, daysSinceNewYear;
            if (gm > 9 || (gm === 9 && gd >= ethNewYearDay)) {
                ethYear = gy - 7;
                if (gm === 9) {
                    daysSinceNewYear = gd - ethNewYearDay;
                } else {
                    daysSinceNewYear = 30 - ethNewYearDay;
                    for (var i = 9; i < gm - 1; i++) {
                        daysSinceNewYear += monthDays[i];
                    }
                    daysSinceNewYear += gd;
                }
            } else {
                ethYear = gy - 8;
                var prevIsLeap = ((gy - 1) % 4 === 0 && (gy - 1) % 100 !== 0) || (gy - 1) % 400 === 0;
                var prevEthNewYearDay = prevIsLeap ? 12 : 11;
                daysSinceNewYear = 30 - prevEthNewYearDay + 92;
                var dayOfYear = 0;
                for (var j = 0; j < gm - 1; j++) {
                    dayOfYear += monthDays[j];
                }
                dayOfYear += gd;
                daysSinceNewYear += dayOfYear;
            }
            var ethMonth = Math.floor(daysSinceNewYear / 30) + 1;
            var ethDay = (daysSinceNewYear % 30) + 1;
            if (ethMonth > 13) ethMonth = 13;
            var ddStr = ('0' + ethDay).slice(-2);
            var mmStr = ('0' + ethMonth).slice(-2);
            var hh = ('0' + d.getHours()).slice(-2);
            var min = ('0' + d.getMinutes()).slice(-2);
            return ddStr + '/' + mmStr + '/' + ethYear + ' ' + hh + ':' + min;
        };

        $scope.updateApprovalDateTimeString = function () {
            if ($scope.referralApprovalDateTimeRaw) {
                var d = new Date($scope.referralApprovalDateTimeRaw);
                if (!isNaN(d.getTime())) {
                    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
                    var str = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
                              pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
                    if ($scope.referralApprovalDateTime) {
                        $scope.referralApprovalDateTime.value = str;
                    }
                    $scope.ethiopianApprovalDateDisplay = toEthiopianDateTime(d);
                } else {
                    $scope.ethiopianApprovalDateDisplay = '';
                }
            } else {
                $scope.ethiopianApprovalDateDisplay = '';
            }
        };

        var getDurationOfStay = function () {
            var previousDurationOfStay = getPreviousDurationOfStay();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousDurationOfStay) || { concept: { uuid: $scope.durationOfStayConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.durationOfStayConceptUuid } };
            }
        };

        var getDurationOfStayUnite = function () {
            var previousDurationOfStayUnite = getPreviousDurationOfStayUnite();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousDurationOfStayUnite) || { concept: { uuid: $scope.durationOfStayUniteConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.durationOfStayUniteConceptUuid } };
            }
        };

        var getAdmissionWard = function () {
            var previousAdmissionWard = getPreviousAdmissionWard();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousAdmissionWard) || { concept: { uuid: $scope.admissionWardConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.admissionWardConceptUuid } };
            }
        };

        var getLinkageVisitType = function () {
            var previousLinkageVisitType = getPreviousLinkageVisitType();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousLinkageVisitType) || { concept: { uuid: $scope.linkageVisitTypeConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.linkageVisitTypeConceptUuid } };
            }
        };

        var getSignature = function () {
            var previousSignature = getPreviousSignature();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousSignature) || { concept: { uuid: $scope.signatureConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.signatureConceptUuid } };
            }
        };

        var getSpecialty = function () {
            var previousSpecialty = getPreviousSpecialty();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousSpecialty) || { concept: { uuid: $scope.specialtyConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.specialtyConceptUuid } };
            }
        };

        var getSuggestedProvider = function () {
            var previousSuggestedProvider = getPreviousSuggestedProvider();
            if (getSelectedConceptName($scope.dispositionCode, $scope.dispositionActions)) {
                return _.cloneDeep(previousSuggestedProvider) || { concept: { uuid: $scope.suggestedProviderConceptUuid } };
            }
            else {
                return { concept: { uuid: $scope.suggestedProviderConceptUuid } };
            }
        };

        var linkageVisitTypes = function () {
            $scope.linkageVisitType = getLinkageVisitType();
            if ($scope.linkageVisitType.value) {
                $scope.opds = true;
                $scope.opdLinkage();
            }
        }

        var suggestedProviders = function () {
            $scope.suggestedProvider = getSuggestedProvider();
            var user_id = $scope.suggestedProvider?.value;
            switch (true) {
                case $scope.specialist:
                    $scope.suggestedProvider.value = $scope.currentDoctors?.find((provider) => provider.user_id == user_id);
                    break;
                case $scope.resident:
                    $scope.suggestedProvider.value = $scope.currentDoctors?.find((provider) => provider.user_id == user_id);
                    break;
            }
            if ($scope.suggestedProvider.value) {
                $scope.currentDoctors = $scope.allDoctors;
                for (var i = 0; i < $scope.currentDoctors.length; i++) {
                    for (var j = 0; j < $scope.specialistProviders.length; j++) {
                        // if ($scope.currentDoctors[i].user_id==$scope.specialistProviders[j].user_id) {
                        // $scope.specialist = true
                        // }

                        if ($scope.suggestedProvider.value == $scope.currentDoctors[i].user_id && $scope.currentDoctors[i].user_id == $scope.specialistProviders[j].user_id) {
                            $scope.specialist = true
                            $scope.physicians = true
                            $scope.providerLinkage();
                            $scope.uncheckExceptSpecialist();
                        }
                    }
                }
                for (var i = 0; i < $scope.currentDoctors.length; i++) {
                    for (var j = 0; j < $scope.residentProviders.length; j++) {
                        // if ($scope.currentDoctors[i].user_id==$scope.residentProviders[j].user_id) {
                        //     $scope.resident = true
                        // }

                        if ($scope.suggestedProvider.value == $scope.currentDoctors[i].user_id && $scope.currentDoctors[i].user_id == $scope.residentProviders[j].user_id) {
                            $scope.resident = true
                            $scope.physicians = true
                            $scope.providerLinkage();
                            $scope.uncheckExceptResident();
                        }
                    }
                }
            }


        }
        var getDispositionActionsPromise = function () {
            var applyAnswers = function (answers) {
                allDispositions = new Bahmni.Clinical.DispostionActionMapper().map(answers);
                $scope.dispositionActions = filterDispositionActions(allDispositions, $scope.$parent.visitSummary);
                $scope.dispositionCode = consultation.disposition && (!consultation.disposition.voided) ? consultation.disposition.code : null;
            };
            if ($rootScope._cachedDispositionAnswers && $rootScope._cachedDispositionAnswers.length) {
                applyAnswers($rootScope._cachedDispositionAnswers);
                return $q.when(true);
            }
            return dispositionService.getDispositionActions().then(function (response) {
                var answers = (response && response.data && response.data.results && response.data.results[0] && response.data.results[0].answers) || [];
                $rootScope._cachedDispositionAnswers = answers;
                applyAnswers(answers);
            });
        };

        var hydrateDispositionDetails = function () {
            $scope.dispositionNote = getDispositionNotes();
                $scope.refers = getRefers();
                $scope.durationOfStay = getDurationOfStay();
                $scope.durationOfStayUnite = getDurationOfStayUnite();
                $scope.admissionWard = getAdmissionWard();
                linkageVisitTypes();
                $scope.signature = getSignature();
                $scope.specialty = getSpecialty();
                $scope.reasonForReferral = getReasonForReferral();
                $scope.clinicalHistory = getClinicalHistory();
                $scope.treatmentProvided = getTreatmentProvided();
                $scope.referralDepartment = getReferralDepartment();
                $scope.patientCondition = getPatientCondition();
                $scope.chiefComplaint = getChiefComplaint();
                $scope.historyOfPresentIllness = getHistoryOfPresentIllness();
                $scope.systolicBP = getSystolicBP();
                $scope.diastolicBP = getDiastolicBP();
                $scope.pulseRate = getPulseRate();
                $scope.respiratoryRate = getRespiratoryRate();
                $scope.bodyTemperature = getBodyTemperature();
                $scope.oxygenSaturation = getOxygenSaturation();
                $scope.onOxygen = getOnOxygen();
                $scope.labResult = getLabResult();
                $scope.referralDiagnosis = getReferralDiagnosis();
                $scope.needAmbulance = getNeedAmbulance();
                $scope.needEscorting = getNeedEscorting();
                $scope.referralApprovedBy = getReferralApprovedBy();
                $scope.referralSeniorPhysicianSpecialty = getReferralSeniorPhysicianSpecialty();
                $scope.referralApprovalMethod = getReferralApprovalMethod();
                $scope.referralApprovalDateTime = getReferralApprovalDateTime();
                $scope.referralApprovalNotes = getReferralApprovalNotes();
                if ($scope.referralApprovalDateTime && $scope.referralApprovalDateTime.value) {
                    var parsed = new Date($scope.referralApprovalDateTime.value);
                    if (!isNaN(parsed.getTime())) {
                        $scope.referralApprovalDateTimeRaw = parsed;
                    }
                } else {
                    $scope.referralApprovalDateTimeRaw = new Date();
                    $scope.updateApprovalDateTimeString();
                }
            buildSeniorPhysiciansList();
            suggestedProviders();
        };

        var getDispositionActions = function (finalDispositionActions, dispositions, action) {
            var copyOfFinalDispositionActions = _.cloneDeep(finalDispositionActions);
            var dispositionPresent = _.find(dispositions, action);
            if (dispositionPresent) {
                copyOfFinalDispositionActions.push(dispositionPresent);
            }
            return copyOfFinalDispositionActions;
        };
        $scope.getTranslatedDisposition = function (dispositionName) {
            var translatedName = Bahmni.Common.Util.TranslationUtil.translateAttribute(dispositionName, Bahmni.Common.Constants.disposition, $translate);
            return translatedName;
        };
        var filterDispositionActions = function (dispositions, visitSummary) {
            var defaultDispositions = ["Undo Discharge", "Admit Patient", "Transfer Patient", "Discharge Patient", "Refer Patient", "Give Appointment", "Keep Patient", "Leaving Against Medical Advice and Service", "Link Patient", "Emergency keep"];
            var finalDispositionActions = _.filter(dispositions, function (disposition) {
                return defaultDispositions.indexOf(disposition.name) < 0;
            });
            var isVisitOpen = visitSummary ? _.isEmpty(visitSummary.stopDateTime) : false;
            if (visitSummary && visitSummary.isDischarged() && isVisitOpen) {
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[0]});
            }
            else if (visitSummary && visitSummary.isAdmitted() && isVisitOpen) {
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[2] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[3] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[4] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[8] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[9] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[7] });
            }
            else {
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[1] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[4] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[8] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[5] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[6] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[9] });
                finalDispositionActions = getDispositionActions(finalDispositionActions, dispositions, { name: defaultDispositions[7] });
            }
            var curDispCode = (consultation.disposition && !consultation.disposition.voided && consultation.disposition.code)
                ? String(consultation.disposition.code).toUpperCase() : '';
            var isAdmittedOrInProcess = (visitSummary && visitSummary.isAdmitted() && !visitSummary.isDischarged()) ||
                (curDispCode === 'ADMIT' || curDispCode === 'EMERGENCY_KEEP' || curDispCode === 'DISCHARGE');
            if (isAdmittedOrInProcess) {
                finalDispositionActions = _.filter(finalDispositionActions, function (d) {
                    return d.name !== 'Close Visit' && d.code !== 'CLOSE_VISIT';
                });
            }
            return finalDispositionActions;
        };

        $scope.isRetrospectiveMode = function () {
            return !_.isEmpty(retrospectiveEntryService.getRetrospectiveEntry());
        };

        $scope.showWarningForEarlierDispositionNote = function () {
            return !$scope.dispositionCode && consultation.disposition;
        };

        var getDispositionNotePromise = function () {
            $scope.referralDepartmentConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000001';
            $scope.patientConditionConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000002';
            $scope.needAmbulanceConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000003';
            $scope.needEscortingConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000004';
            $scope.referralApprovedByConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000005';
            $scope.referralSeniorPhysicianSpecialtyConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000006';
            $scope.referralApprovalMethodConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000007';
            $scope.referralApprovalDateTimeConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000008';
            $scope.referralApprovalNotesConceptUuid = 'a1b2c3d4-e5f6-7890-abcd-100000000009';
            $scope.chiefComplaintConceptUuid = '160531AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.historyOfPresentIllnessConceptUuid = '1390AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.systolicBPConceptUuid = '5085AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.diastolicBPConceptUuid = '5086AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.pulseRateConceptUuid = '5087AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.respiratoryRateConceptUuid = '5242AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.bodyTemperatureConceptUuid = '9bb0795c-4ff0-0305-1990-000000000020';
            $scope.oxygenSaturationConceptUuid = '5092AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.onOxygenConceptUuid = '6212e416-d1bd-4126-b159-83845b59f3f0';
            $scope.labResultConceptUuid = '161577AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            $scope.referralDiagnosisConceptUuid = 'd3681d2a-5e07-11ef-8f7c-0242ac120002';
            return $q.all([
                dispositionService.getDispositionNoteConcept().then(function (response) {
                    $scope.dispositionNoteConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.dispositionNoteConceptUuid;
                }).catch(function (err) { console.warn("Error loading disposition note concept", err); }),
                dispositionService.getRefersConcept().then(function (response) {
                    $scope.refersConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.refersConceptUuid;
                }).catch(function (err) { console.warn("Error loading refers concept", err); }),
                dispositionService.getDurationOfStayConcept().then(function (response) {
                    $scope.durationOfStayConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.durationOfStayConceptUuid;
                }).catch(function (err) { console.warn("Error loading duration of stay concept", err); }),
                dispositionService.getDurationOfStayUniteConcept().then(function (response) {
                    $scope.durationOfStayUniteConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.durationOfStayUniteConceptUuid;
                }).catch(function (err) { console.warn("Error loading duration of stay unit concept", err); }),
                dispositionService.getAdmissionWardConcept().then(function (response) {
                    $scope.admissionWardConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.admissionWardConceptUuid;
                }).catch(function (err) { console.warn("Error loading admission ward concept", err); }),
                dispositionService.getLinkageVisitTypeConcept().then(function (response) {
                    $scope.linkageVisitTypeConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.linkageVisitTypeConceptUuid;
                }).catch(function (err) { console.warn("Error loading linkage visit type concept", err); }),
                dispositionService.getSignatureConcept().then(function (response) {
                    $scope.signatureConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.signatureConceptUuid;
                }).catch(function (err) { console.warn("Error loading signature concept", err); }),
                dispositionService.getSpecialtyConcept().then(function (response) {
                    $scope.specialtyConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.specialtyConceptUuid;
                }).catch(function (err) { console.warn("Error loading specialty concept", err); }),
                dispositionService.getSuggestedProviderConcept().then(function (response) {
                    $scope.suggestedProviderConceptUuid = (response.data.results && response.data.results[0]) ? response.data.results[0].uuid : $scope.suggestedProviderConceptUuid;
                }).catch(function (err) { console.warn("Error loading suggested provider concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Reason for referral (text)&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.reasonForReferralConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Reason for referral concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Relevant clinical history&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.clinicalHistoryConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Relevant clinical history concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Treatment provided&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.treatmentProvidedConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Treatment provided concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Referral department&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.referralDepartmentConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Referral department concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Patient condition at referral&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.patientConditionConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Patient condition at referral concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Need ambulance&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.needAmbulanceConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Need ambulance concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Need escorting professionals&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.needEscortingConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Need escorting professionals concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Referral Approved By&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.referralApprovedByConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Referral Approved By concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Referral Senior Physician Specialty&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.referralSeniorPhysicianSpecialtyConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Referral Senior Physician Specialty concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Referral Approval Method&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.referralApprovalMethodConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Referral Approval Method concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Referral Approval DateTime&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.referralApprovalDateTimeConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Referral Approval DateTime concept", err); }),
                $http.get(Bahmni.Common.Constants.conceptSearchByFullNameUrl + "&name=Referral Approval Notes&v=custom:(uuid)", {cache: true}).then(function (response) {
                    if (response.data.results && response.data.results[0]) {
                        $scope.referralApprovalNotesConceptUuid = response.data.results[0].uuid;
                    }
                }).catch(function (err) { console.warn("Error loading Referral Approval Notes concept", err); })
            ]);
        };

        var loadDispositionActions = function () {
            var actionsPromise = getDispositionActionsPromise();
            actionsPromise.then(function () {
                initSecondaryData();
                getDispositionNotePromise().then(hydrateDispositionDetails);
            });
            return actionsPromise;
        };

        $scope.clearDispositionNote = function () {
            $scope.dispositionNote.value = null;
            $scope.refers.value = null;
            $scope.durationOfStay.value = null;
            $scope.durationOfStayUnite.value = null;
            $scope.admissionWard.value = null;
            $scope.linkageVisitType.value = null;
            $scope.signature.value = null;
            $scope.specialty.value = null;
            $scope.suggestedProvider.value = null;
            $scope.reasonForReferral.value = null;
            $scope.clinicalHistory.value = null;
            $scope.treatmentProvided.value = null;
            if ($scope.referralDepartment) $scope.referralDepartment.value = null;
            if ($scope.patientCondition) $scope.patientCondition.value = null;
            if ($scope.chiefComplaint) $scope.chiefComplaint.value = null;
            if ($scope.historyOfPresentIllness) $scope.historyOfPresentIllness.value = null;
            if ($scope.systolicBP) $scope.systolicBP.value = null;
            if ($scope.diastolicBP) $scope.diastolicBP.value = null;
            if ($scope.pulseRate) $scope.pulseRate.value = null;
            if ($scope.respiratoryRate) $scope.respiratoryRate.value = null;
            if ($scope.bodyTemperature) $scope.bodyTemperature.value = null;
            if ($scope.oxygenSaturation) $scope.oxygenSaturation.value = null;
            if ($scope.onOxygen) $scope.onOxygen.value = null;
            if ($scope.labResult) $scope.labResult.value = null;
            if ($scope.referralDiagnosis) $scope.referralDiagnosis.value = null;
            if ($scope.needAmbulance) $scope.needAmbulance.value = null;
            if ($scope.needEscorting) $scope.needEscorting.value = null;
            if ($scope.referralApprovedBy) $scope.referralApprovedBy.value = null;
            if ($scope.referralSeniorPhysicianSpecialty) $scope.referralSeniorPhysicianSpecialty.value = null;
            if ($scope.referralApprovalMethod) $scope.referralApprovalMethod.value = null;
            if ($scope.referralApprovalDateTime) $scope.referralApprovalDateTime.value = null;
            if ($scope.referralApprovalNotes) $scope.referralApprovalNotes.value = null;
            $scope.referralApprovalDateTimeRaw = null;
        };

        var getSelectedConceptName = function (dispositionCode, dispositions) {
            var selectedDispositionConceptName = _.findLast(dispositions, { code: dispositionCode }) || {};
            return selectedDispositionConceptName.name;
        };

        var booleanConceptUuids = [
            '6212e416-d1bd-4126-b159-83845b59f3f0'
        ];
        var convertObsValue = function (obs, conceptUuid) {
            var clone = _.clone(obs);
            if (clone.value === null || clone.value === undefined || clone.value === '') return clone;
            if (booleanConceptUuids.indexOf(conceptUuid) >= 0) {
                clone.value = (clone.value === true || clone.value === 'Yes' || clone.value === 'true') ? 'true' : 'false';
            } else {
                clone.value = String(clone.value);
            }
            return clone;
        };

        var getSelectedDisposition = function () {
            if ($scope.dispositionCode) {
                $scope.dispositionNote.voided = !$scope.dispositionNote.value;
                $scope.refers.voided = !$scope.refers.value;
                $scope.durationOfStay.voided = !$scope.durationOfStay.value;
                $scope.durationOfStayUnite.voided = !$scope.durationOfStayUnite.value;
                $scope.admissionWard.voided = !$scope.admissionWard.value;
                $scope.linkageVisitType.voided = !$scope.linkageVisitType.value;
                $scope.signature.voided = !$scope.signature.value;
                $scope.specialty.voided = !$scope.specialty.value;
                $scope.suggestedProvider.voided = !$scope.suggestedProvider.value;
                $scope.reasonForReferral.voided = !$scope.reasonForReferral.value;
                $scope.clinicalHistory.voided = !$scope.clinicalHistory.value;
                $scope.treatmentProvided.voided = !$scope.treatmentProvided.value;
                if ($scope.referralDepartment) $scope.referralDepartment.voided = !$scope.referralDepartment.value;
                if ($scope.patientCondition) $scope.patientCondition.voided = !$scope.patientCondition.value;
                if ($scope.chiefComplaint) $scope.chiefComplaint.voided = !$scope.chiefComplaint.value;
                if ($scope.historyOfPresentIllness) $scope.historyOfPresentIllness.voided = !$scope.historyOfPresentIllness.value;
                if ($scope.systolicBP) $scope.systolicBP.voided = !$scope.systolicBP.value;
                if ($scope.diastolicBP) $scope.diastolicBP.voided = !$scope.diastolicBP.value;
                if ($scope.pulseRate) $scope.pulseRate.voided = !$scope.pulseRate.value;
                if ($scope.respiratoryRate) $scope.respiratoryRate.voided = !$scope.respiratoryRate.value;
                if ($scope.bodyTemperature) $scope.bodyTemperature.voided = !$scope.bodyTemperature.value;
                if ($scope.oxygenSaturation) $scope.oxygenSaturation.voided = !$scope.oxygenSaturation.value;
                if ($scope.onOxygen) $scope.onOxygen.voided = !$scope.onOxygen.value;
                if ($scope.labResult) $scope.labResult.voided = !$scope.labResult.value;
                if ($scope.referralDiagnosis) $scope.referralDiagnosis.voided = !$scope.referralDiagnosis.value;
                if ($scope.needAmbulance) $scope.needAmbulance.voided = !$scope.needAmbulance.value;
                if ($scope.needEscorting) $scope.needEscorting.voided = !$scope.needEscorting.value;
                if ($scope.referralApprovedBy) $scope.referralApprovedBy.voided = !$scope.referralApprovedBy.value;
                if ($scope.referralSeniorPhysicianSpecialty) $scope.referralSeniorPhysicianSpecialty.voided = !$scope.referralSeniorPhysicianSpecialty.value;
                if ($scope.referralApprovalMethod) $scope.referralApprovalMethod.voided = !$scope.referralApprovalMethod.value;
                if ($scope.referralApprovalDateTime) $scope.referralApprovalDateTime.voided = !$scope.referralApprovalDateTime.value;
                if ($scope.referralApprovalNotes) $scope.referralApprovalNotes.voided = !$scope.referralApprovalNotes.value;
                var disposition = {
                    additionalObs: [], referObs: [], durationOfStayObs: [], durationOfStayUniteObs: [], admissionWardObs: [], linkageVisitTypeObs: [],
                    signatureObs: [], specialtyObs: [], suggestedProviderObs: [], dispositionNoteObs: [],
                    reasonForReferralObs: [], clinicalHistoryObs: [], treatmentProvidedObs: [],
                    referralDepartmentObs: [], patientConditionObs: [], chiefComplaintObs: [], historyOfPresentIllnessObs: [],
                    systolicBPObs: [], diastolicBPObs: [], pulseRateObs: [], respiratoryRateObs: [],
                    bodyTemperatureObs: [], oxygenSaturationObs: [], onOxygenObs: [],
                    labResultObs: [], referralDiagnosisObs: [], needAmbulanceObs: [], needEscortingObs: [],
                    referralApprovedByObs: [], referralSeniorPhysicianSpecialtyObs: [],
                    referralApprovalMethodObs: [], referralApprovalDateTimeObs: [], referralApprovalNotesObs: [],
                    dispositionDateTime: consultation.disposition && consultation.disposition.dispositionDateTime,
                    code: $scope.dispositionCode,
                    conceptName: getSelectedConceptName($scope.dispositionCode, allDispositions)
                };
                if ($scope.dispositionNote.value || $scope.dispositionNote.uuid || $scope.refers.value || $scope.refers.uuid || $scope.admissionWard.value || $scope.admissionWard.uuid || $scope.linkageVisitType.value || $scope.linkageVisitType.uuid || $scope.durationOfStay.value || $scope.durationOfStay.uuid || $scope.specialty.value || $scope.specialty.uuid || $scope.suggestedProvider.value || $scope.suggestedProvider.uuid || $scope.signature.value || $scope.signature.uuid || $scope.reasonForReferral.value || $scope.reasonForReferral.uuid || $scope.clinicalHistory.value || $scope.clinicalHistory.uuid || $scope.treatmentProvided.value || $scope.treatmentProvided.uuid || $scope.referralDepartment.value || $scope.referralDepartment.uuid || $scope.patientCondition.value || $scope.patientCondition.uuid || $scope.chiefComplaint.value || $scope.chiefComplaint.uuid || $scope.historyOfPresentIllness.value || $scope.historyOfPresentIllness.uuid || $scope.systolicBP.value || $scope.systolicBP.uuid || $scope.diastolicBP.value || $scope.diastolicBP.uuid || $scope.pulseRate.value || $scope.pulseRate.uuid || $scope.respiratoryRate.value || $scope.respiratoryRate.uuid || $scope.bodyTemperature.value || $scope.bodyTemperature.uuid || $scope.oxygenSaturation.value || $scope.oxygenSaturation.uuid || $scope.onOxygen.value || $scope.onOxygen.uuid || $scope.labResult.value || $scope.labResult.uuid || $scope.referralDiagnosis.value || $scope.referralDiagnosis.uuid || $scope.needAmbulance.value || $scope.needAmbulance.uuid || $scope.needEscorting.value || $scope.needEscorting.uuid || ($scope.referralApprovedBy && ($scope.referralApprovedBy.value || $scope.referralApprovedBy.uuid)) || ($scope.referralSeniorPhysicianSpecialty && ($scope.referralSeniorPhysicianSpecialty.value || $scope.referralSeniorPhysicianSpecialty.uuid)) || ($scope.referralApprovalMethod && ($scope.referralApprovalMethod.value || $scope.referralApprovalMethod.uuid)) || ($scope.referralApprovalDateTime && ($scope.referralApprovalDateTime.value || $scope.referralApprovalDateTime.uuid)) || ($scope.referralApprovalNotes && ($scope.referralApprovalNotes.value || $scope.referralApprovalNotes.uuid))) {
                    if ($scope.dispositionNote.value || $scope.dispositionNote.uuid) {
                        disposition.dispositionNoteObs = [_.clone($scope.dispositionNote)];
                    }
                    if ($scope.refers.value || $scope.refers.uuid) {
                        disposition.referObs = [_.clone($scope.refers)];
                    }
                    if ($scope.durationOfStay.value || $scope.durationOfStay.uuid) {
                        disposition.durationOfStayObs = [_.clone($scope.durationOfStay)];
                        disposition.durationOfStayUniteObs = [_.clone($scope.durationOfStayUnite)];
                    }
                    if ($scope.admissionWard.value || $scope.admissionWard.uuid) {
                        disposition.admissionWardObs = [_.clone($scope.admissionWard)];
                    }
                    if ($scope.linkageVisitType.value || $scope.linkageVisitType.uuid) {
                        disposition.linkageVisitTypeObs = [_.clone($scope.linkageVisitType)];
                    }
                    if ($scope.specialty.value || $scope.specialty.uuid) {
                        disposition.specialtyObs = [_.clone($scope.specialty)];
                    }
                    if ($scope.suggestedProvider.value) {
                        disposition.suggestedProviderObs = [_.clone($scope.suggestedProvider)];
                        disposition.suggestedProviderObs[0].value = ($scope.suggestedProvider.value.user_id || $scope.suggestedProvider.value.uuid || '').toString();
                    }
                    if ($scope.signature.value || $scope.signature.uuid) {
                        disposition.signatureObs = [_.clone($scope.signature)];
                    }
                    if ($scope.reasonForReferral.value || $scope.reasonForReferral.uuid) {
                        disposition.reasonForReferralObs = [_.clone($scope.reasonForReferral)];
                    }
                    if ($scope.clinicalHistory.value || $scope.clinicalHistory.uuid) {
                        disposition.clinicalHistoryObs = [_.clone($scope.clinicalHistory)];
                    }
                    if ($scope.treatmentProvided.value || $scope.treatmentProvided.uuid) {
                        disposition.treatmentProvidedObs = [_.clone($scope.treatmentProvided)];
                    }
                    if ($scope.referralDepartment.value || $scope.referralDepartment.uuid) {
                        disposition.referralDepartmentObs = [_.clone($scope.referralDepartment)];
                    }
                    if ($scope.patientCondition.value || $scope.patientCondition.uuid) {
                        disposition.patientConditionObs = [_.clone($scope.patientCondition)];
                    }
                    if ($scope.chiefComplaint.value || $scope.chiefComplaint.uuid) {
                        disposition.chiefComplaintObs = [_.clone($scope.chiefComplaint)];
                    }
                    if ($scope.historyOfPresentIllness.value || $scope.historyOfPresentIllness.uuid) {
                        disposition.historyOfPresentIllnessObs = [_.clone($scope.historyOfPresentIllness)];
                    }
                    if ($scope.systolicBP.value || $scope.systolicBP.uuid) {
                        disposition.systolicBPObs = [convertObsValue($scope.systolicBP, $scope.systolicBPConceptUuid)];
                    }
                    if ($scope.diastolicBP.value || $scope.diastolicBP.uuid) {
                        disposition.diastolicBPObs = [convertObsValue($scope.diastolicBP, $scope.diastolicBPConceptUuid)];
                    }
                    if ($scope.pulseRate.value || $scope.pulseRate.uuid) {
                        disposition.pulseRateObs = [convertObsValue($scope.pulseRate, $scope.pulseRateConceptUuid)];
                    }
                    if ($scope.respiratoryRate.value || $scope.respiratoryRate.uuid) {
                        disposition.respiratoryRateObs = [convertObsValue($scope.respiratoryRate, $scope.respiratoryRateConceptUuid)];
                    }
                    if ($scope.bodyTemperature.value || $scope.bodyTemperature.uuid) {
                        disposition.bodyTemperatureObs = [convertObsValue($scope.bodyTemperature, $scope.bodyTemperatureConceptUuid)];
                    }
                    if ($scope.oxygenSaturation.value || $scope.oxygenSaturation.uuid) {
                        disposition.oxygenSaturationObs = [convertObsValue($scope.oxygenSaturation, $scope.oxygenSaturationConceptUuid)];
                    }
                    if ($scope.onOxygen.value || $scope.onOxygen.uuid) {
                        disposition.onOxygenObs = [convertObsValue($scope.onOxygen, $scope.onOxygenConceptUuid)];
                    }
                    if ($scope.labResult.value || $scope.labResult.uuid) {
                        disposition.labResultObs = [_.clone($scope.labResult)];
                    }
                    if ($scope.referralDiagnosis.value || $scope.referralDiagnosis.uuid) {
                        disposition.referralDiagnosisObs = [_.clone($scope.referralDiagnosis)];
                    }
                    if ($scope.needAmbulance.value || $scope.needAmbulance.uuid) {
                        disposition.needAmbulanceObs = [_.clone($scope.needAmbulance)];
                    }
                    if ($scope.needEscorting.value || $scope.needEscorting.uuid) {
                        disposition.needEscortingObs = [_.clone($scope.needEscorting)];
                    }
                    if ($scope.referralApprovedBy && ($scope.referralApprovedBy.value || $scope.referralApprovedBy.uuid)) {
                        disposition.referralApprovedByObs = [_.clone($scope.referralApprovedBy)];
                    }
                    if ($scope.referralSeniorPhysicianSpecialty && ($scope.referralSeniorPhysicianSpecialty.value || $scope.referralSeniorPhysicianSpecialty.uuid)) {
                        disposition.referralSeniorPhysicianSpecialtyObs = [_.clone($scope.referralSeniorPhysicianSpecialty)];
                    }
                    if ($scope.referralApprovalMethod && ($scope.referralApprovalMethod.value || $scope.referralApprovalMethod.uuid)) {
                        disposition.referralApprovalMethodObs = [_.clone($scope.referralApprovalMethod)];
                    }
                    if ($scope.referralApprovalDateTime && ($scope.referralApprovalDateTime.value || $scope.referralApprovalDateTime.uuid)) {
                        disposition.referralApprovalDateTimeObs = [_.clone($scope.referralApprovalDateTime)];
                    }
                    if ($scope.referralApprovalNotes && ($scope.referralApprovalNotes.value || $scope.referralApprovalNotes.uuid)) {
                        disposition.referralApprovalNotesObs = [_.clone($scope.referralApprovalNotes)];
                    }
                    disposition.additionalObs = [...disposition.referObs, ...disposition.dispositionNoteObs, ...disposition.durationOfStayObs, ...disposition.durationOfStayUniteObs, ...disposition.admissionWardObs, ...disposition.linkageVisitTypeObs, ...disposition.specialtyObs, ...disposition.suggestedProviderObs, ...disposition.signatureObs, ...disposition.reasonForReferralObs, ...disposition.clinicalHistoryObs, ...disposition.treatmentProvidedObs, ...disposition.referralDepartmentObs, ...disposition.patientConditionObs, ...disposition.chiefComplaintObs, ...disposition.historyOfPresentIllnessObs, ...disposition.systolicBPObs, ...disposition.diastolicBPObs, ...disposition.pulseRateObs, ...disposition.respiratoryRateObs, ...disposition.bodyTemperatureObs, ...disposition.oxygenSaturationObs, ...disposition.onOxygenObs, ...disposition.labResultObs, ...disposition.referralDiagnosisObs, ...disposition.needAmbulanceObs, ...disposition.needEscortingObs, ...disposition.referralApprovedByObs, ...disposition.referralSeniorPhysicianSpecialtyObs, ...disposition.referralApprovalMethodObs, ...disposition.referralApprovalDateTimeObs, ...disposition.referralApprovalNotesObs];
                }
                return disposition;
            }
        };

        spinner.forPromise(loadDispositionActions(), '#disposition');

        // --- Give Appointment (APPOINTMENT disposition) ---
        $scope.apptServices = [];
        $scope.apptFilteredServices = [];
        $scope.apptFilteredProviders = [];
        $scope.apptLocations = [];
        $scope.apptSaved = false;
        $scope.apptSaving = false;
        $scope.apptSaveMsg = '';
        $scope.apptSaveErr = '';
        $scope.apptForm = {
            speciality: '',
            service: null,
            provider: null,
            location: null,
            dateObj: new Date(),
            ethDateStr: '',
            startTime: '09:00',
            startAmPm: 'AM',
            endTime: '09:30',
            endAmPm: 'AM',
            comments: ''
        };

        var appointmentMetaLoaded = false;
        var loadAppointmentMeta = function () {
            if (appointmentMetaLoaded) return;
            appointmentMetaLoaded = true;
            $http.get('/openmrs/ws/rest/v1/appointmentService/all/default', { cache: true, withCredentials: true }).then(function (r) {
                $scope.apptServices = Array.isArray(r.data) ? r.data : [];
                $scope.apptFilteredServices = $scope.apptServices;
            }).catch(function () {});
            $http.get('/openmrs/ws/rest/v1/location', { cache: true, params: { tag: 'Appointment Location', v: 'default' }, withCredentials: true }).then(function (r) {
                $scope.apptLocations = (r.data && r.data.results) || [];
            }).catch(function () {});
        };

        var formatEthFromDate = function (jsDate) {
            try {
                if (window.jQuery && window.jQuery.calendars) {
                    var cg = window.jQuery.calendars.instance('gregorian');
                    var ce = window.jQuery.calendars.instance('ethiopian', 'am');
                    var gd = cg.newDate(jsDate.getFullYear(), jsDate.getMonth() + 1, jsDate.getDate());
                    var ed = ce.fromJD(cg.toJD(gd));
                    return ce.formatDate('dd/mm/yyyy', ed);
                }
            } catch (e) {}
            return '';
        };

        var initDispositionApptDatePicker = function () {
            setTimeout(function () {
                var el = document.getElementById('dispApptDate');
                if (!el || !window.jQuery || !window.jQuery.calendars) return;
                var $el = window.jQuery(el);
                if ($el.data('ethInit')) return;
                $el.data('ethInit', true);
                var ce = window.jQuery.calendars.instance('ethiopian', 'am');
                var cg = window.jQuery.calendars.instance('gregorian');
                var todayJd = cg.toJD(cg.newDate(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()));
                var ethMin = ce.fromJD(todayJd);
                if (!$scope.apptForm.ethDateStr) {
                    $scope.$applyAsync(function () {
                        $scope.apptForm.ethDateStr = ce.formatDate('dd/mm/yyyy', ethMin);
                    });
                }
                $el.calendarsPicker({
                    calendar: ce,
                    dateFormat: 'dd/mm/yyyy',
                    minDate: ethMin,
                    onSelect: function (dates) {
                        if (dates && dates[0]) {
                            var ed = dates[0];
                            var gd = cg.fromJD(ce.toJD(ed));
                            var jsDate = new Date(gd.year(), gd.month() - 1, gd.day());
                            var formatted = ce.formatDate('dd/mm/yyyy', ed);
                            try { $el.calendarsPicker('hide'); } catch (ex) {}
                            $scope.$applyAsync(function () {
                                $scope.apptForm.dateObj = jsDate;
                                $scope.apptForm.ethDateStr = formatted;
                            });
                        }
                    }
                });
            }, 150);
        };

        $scope.$watch('dispositionCode', function (newVal) {
            if (newVal === 'APPOINTMENT') {
                $scope.apptFilteredProviders = $scope.allDoctors || [];
                if (!$scope.apptForm.ethDateStr) {
                    $scope.apptForm.ethDateStr = formatEthFromDate($scope.apptForm.dateObj || new Date());
                }
                initDispositionApptDatePicker();
            }
        });

        $scope.onApptSpecialityChange = function () {
            var spec = $scope.apptForm.speciality;
            if (!spec) {
                $scope.apptFilteredServices = $scope.apptServices;
                $scope.apptFilteredProviders = $scope.allDoctors || [];
            } else {
                $scope.apptFilteredServices = ($scope.apptServices || []).filter(function (s) {
                    return s.speciality && s.speciality.name === spec;
                });
                $scope.apptFilteredProviders = ($scope.allDoctors || []).filter(function (d) {
                    return d.specialities && d.specialities.indexOf(spec) !== -1;
                });
            }
        };

        var parseTimeParts = function (timeStr, ampm) {
            var m = /^(\d{1,2}):(\d{2})$/.exec((timeStr || '').trim());
            if (!m) return null;
            var h = parseInt(m[1], 10);
            var min = parseInt(m[2], 10);
            if (h < 1 || h > 12 || min < 0 || min > 59) return null;
            if (ampm === 'PM' && h < 12) h += 12;
            if (ampm === 'AM' && h === 12) h = 0;
            return { h: h, m: min };
        };

        $scope.onApptStartTimeChange = function () {
            var parts = parseTimeParts($scope.apptForm.startTime, $scope.apptForm.startAmPm);
            if (!parts) return;
            var mins = ($scope.apptForm.service && $scope.apptForm.service.durationMins) ? parseInt($scope.apptForm.service.durationMins, 10) : 30;
            var total = parts.h * 60 + parts.m + mins;
            var eh = Math.floor(total / 60) % 24;
            var em = total % 60;
            var eAmPm = eh >= 12 ? 'PM' : 'AM';
            var dispH = eh % 12;
            if (dispH === 0) dispH = 12;
            $scope.apptForm.endTime = String(dispH).padStart(2, '0') + ':' + String(em).padStart(2, '0');
            $scope.apptForm.endAmPm = eAmPm;
        };

        $scope.onApptServiceChange = function () {
            var svc = $scope.apptForm.service;
            if (svc && svc.location && svc.location.uuid) {
                var matched = ($scope.apptLocations || []).find(function (l) { return l.uuid === svc.location.uuid; });
                if (matched) $scope.apptForm.location = matched;
            }
            $scope.onApptStartTimeChange();
        };

        $scope.saveDispositionAppointment = function () {
            $scope.apptSaveMsg = '';
            $scope.apptSaveErr = '';
            var svc = $scope.apptForm.service;
            if (!svc || !svc.uuid) {
                $scope.apptSaveErr = 'Please select a Service.';
                return $q.reject('Missing service');
            }
            var d = $scope.apptForm.dateObj || new Date();
            var st = parseTimeParts($scope.apptForm.startTime, $scope.apptForm.startAmPm);
            var et = parseTimeParts($scope.apptForm.endTime, $scope.apptForm.endAmPm);
            if (!st || !et) {
                $scope.apptSaveErr = 'Please enter valid Start and End time (hh:mm).';
                return $q.reject('Invalid time');
            }
            var startDt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), st.h, st.m, 0, 0);
            var endDt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), et.h, et.m, 0, 0);
            if (endDt <= startDt) {
                $scope.apptSaveErr = 'End time must be after Start time.';
                return $q.reject('End time before start time');
            }
            var payload = {
                patientUuid: $scope.patientUuid || ($scope.patient && $scope.patient.uuid),
                serviceUuid: svc.uuid,
                startDateTime: startDt.toISOString(),
                endDateTime: endDt.toISOString(),
                providers: $scope.apptForm.provider ? [{ uuid: $scope.apptForm.provider.uuid, response: 'ACCEPTED' }] : [],
                locationUuid: $scope.apptForm.location ? $scope.apptForm.location.uuid : null,
                appointmentKind: 'Scheduled',
                status: 'Scheduled',
                comments: $scope.apptForm.comments || ($scope.dispositionNote && $scope.dispositionNote.value) || ''
            };
            $scope.apptSaving = true;
            return $http.post('/openmrs/ws/rest/v1/appointment', payload, { withCredentials: true }).then(function () {
                $scope.apptSaving = false;
                $scope.apptSaved = true;
                $scope.apptSaveMsg = 'Appointment scheduled and added to Appointments List!';
            }).catch(function (err) {
                $scope.apptSaving = false;
                $scope.apptSaveErr = (err && err.data && err.data.error && err.data.error.message) || 'Failed to save appointment.';
            });
        };

        // --- Leaving Against Medical Advice and Service (LEAVING_AGAINST) ---
        $scope.lamaSaving = false;
        $scope.lamaSaved = false;
        $scope.lamaSaveMsg = '';
        $scope.lamaSaveErr = '';
        $scope.lamaForm = {
            reason: '',
            risksExplained: 'Yes',
            witnessName: '',
            signedBy: '',
            notes: '',
            images: [],
            videos: []
        };

        var convertImageToPng = function (dataUrl, callback) {
            var img = new Image();
            img.onload = function () {
                try {
                    var canvas = document.createElement('canvas');
                    canvas.width = img.naturalWidth || img.width || 1;
                    canvas.height = img.naturalHeight || img.height || 1;
                    var ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    callback(canvas.toDataURL('image/png'));
                } catch (e) {
                    callback(dataUrl);
                }
            };
            img.onerror = function () { callback(dataUrl); };
            img.src = dataUrl;
        };

        $scope.onLamaFilesSelected = function (fileList, mediaType) {
            if (!fileList || !fileList.length) return;
            Array.prototype.forEach.call(fileList, function (file) {
                var reader = new FileReader();
                reader.onload = function (ev) {
                    var rawUrl = ev.target.result;
                    var finalizeEntry = function (finalUrl, finalName) {
                        $scope.$applyAsync(function () {
                            var entry = {
                                name: finalName,
                                dataUrl: finalUrl,
                                previewUrl: URL.createObjectURL(file)
                            };
                            if (mediaType === 'video') {
                                $scope.lamaForm.videos.push(entry);
                            } else {
                                $scope.lamaForm.images.push(entry);
                            }
                            $scope.lamaSaved = false;
                        });
                    };
                    if (mediaType === 'image') {
                        var ext = (file.name && file.name.indexOf('.') >= 0) ? file.name.split('.').pop().toLowerCase() : '';
                        var mimeMatch = /^data:image\/([^;]+);/i.exec(rawUrl);
                        var mimeFmt = mimeMatch ? mimeMatch[1].toLowerCase() : ext;
                        if (mimeFmt === 'jpg') mimeFmt = 'jpeg';
                        if (['png', 'jpeg', 'gif'].indexOf(mimeFmt) === -1) {
                            var pngName = (file.name && file.name.lastIndexOf('.') > 0)
                                ? file.name.substring(0, file.name.lastIndexOf('.')) + '.png'
                                : (file.name || 'image') + '.png';
                            convertImageToPng(rawUrl, function (pngDataUrl) {
                                finalizeEntry(pngDataUrl, pngName);
                            });
                            return;
                        }
                    }
                    finalizeEntry(rawUrl, file.name);
                };
                reader.readAsDataURL(file);
            });
        };

        $scope.removeLamaMedia = function (mediaType, idx) {
            if (mediaType === 'video') {
                $scope.lamaForm.videos.splice(idx, 1);
            } else {
                $scope.lamaForm.images.splice(idx, 1);
            }
            $scope.lamaSaved = false;
        };

        var uploadSingleLamaMedia = function (item, mediaType, patientUuid) {
            var dataUrl = item.dataUrl || '';
            var searchStr = ';base64,';
            var b64Idx = dataUrl.indexOf(searchStr);
            var b64Content = b64Idx >= 0 ? dataUrl.substring(b64Idx + searchStr.length) : dataUrl;
            var mimeMatch = /^data:[^/]+\/([^;]+);/i.exec(dataUrl);
            var format = (mimeMatch ? mimeMatch[1].toLowerCase() : '') || ((item.name && item.name.indexOf('.') >= 0) ? item.name.split('.').pop().toLowerCase() : (mediaType === 'video' ? 'mp4' : 'png'));
            if (mediaType === 'image') {
                if (format === 'jpg') format = 'jpeg';
                if (['png', 'jpeg', 'gif'].indexOf(format) === -1) format = 'png';
            } else {
                format = (item.name && item.name.indexOf('.') >= 0) ? item.name.split('.').pop().toLowerCase() : 'mp4';
            }
            var baseName = (item.name && item.name.lastIndexOf('.') > 0) ? item.name.substring(0, item.name.lastIndexOf('.')) : (mediaType === 'video' ? 'lama_video' : 'lama_image');
            return $http.post('/openmrs/ws/rest/v1/bahmnicore/visitDocument/uploadDocument', {
                content: b64Content,
                format: format,
                patientUuid: patientUuid,
                encounterTypeName: 'Consultation',
                fileType: mediaType,
                fileName: baseName
            }, { withCredentials: true });
        };

        $scope.saveLamaForm = function () {
            $scope.lamaSaveMsg = '';
            $scope.lamaSaveErr = '';
            var ptUuid = $scope.patientUuid || ($scope.patient && $scope.patient.uuid);
            var allMedia = [];
            ($scope.lamaForm.images || []).forEach(function (img) { allMedia.push({ item: img, type: 'image' }); });
            ($scope.lamaForm.videos || []).forEach(function (vid) { allMedia.push({ item: vid, type: 'video' }); });

            $scope.lamaSaving = true;
            var uploads = allMedia.map(function (m) {
                return uploadSingleLamaMedia(m.item, m.type, ptUuid).then(function (resp) {
                    return m.type + ': ' + ((resp.data && resp.data.url) || m.item.name);
                });
            });

            return $q.all(uploads).then(function (uploadedUrls) {
                var summaryParts = [];
                if ($scope.lamaForm.reason) summaryParts.push('Reason: ' + $scope.lamaForm.reason);
                if ($scope.lamaForm.risksExplained) summaryParts.push('Risks Explained: ' + $scope.lamaForm.risksExplained);
                if ($scope.lamaForm.witnessName) summaryParts.push('Witness: ' + $scope.lamaForm.witnessName);
                if ($scope.lamaForm.signedBy) summaryParts.push('Signed By: ' + $scope.lamaForm.signedBy);
                if ($scope.lamaForm.notes) summaryParts.push('Details: ' + $scope.lamaForm.notes);
                if (uploadedUrls.length > 0) summaryParts.push('Uploaded Media: ' + uploadedUrls.join(', '));
                if (summaryParts.length > 0 && $scope.dispositionNote) {
                    $scope.dispositionNote.value = summaryParts.join(' | ');
                }
                $scope.lamaSaving = false;
                $scope.lamaSaved = true;
                $scope.lamaSaveMsg = uploadedUrls.length > 0
                    ? ('Saved LAMA details and uploaded ' + uploadedUrls.length + ' file(s)!')
                    : 'LAMA details saved to Disposition Notes!';
            }).catch(function (err) {
                $scope.lamaSaving = false;
                $scope.lamaSaveErr = (err && err.data && err.data.error && err.data.error.message) || 'Failed to upload media. Please check file size/format.';
            });
        };

        var formatTime12h = function (jsDate) {
            var d = jsDate instanceof Date ? jsDate : new Date(jsDate);
            if (isNaN(d.getTime())) return { time: '09:00', ampm: 'AM' };
            var h = d.getHours();
            var m = d.getMinutes();
            var ap = h >= 12 ? 'PM' : 'AM';
            var h12 = h % 12 || 12;
            return {
                time: (h12 < 10 ? '0' : '') + h12 + ':' + (m < 10 ? '0' : '') + m,
                ampm: ap
            };
        };

        var initEthDatePicker = function (elementId, fieldKey) {
            setTimeout(function () {
                var el = document.getElementById(elementId);
                if (!el || !window.jQuery || !window.jQuery.calendars) return;
                var $el = window.jQuery(el);
                if ($el.data('ethDsInit')) return;
                $el.data('ethDsInit', true);
                var ce = window.jQuery.calendars.instance('ethiopian', 'am');
                $el.calendarsPicker({
                    calendar: ce,
                    dateFormat: 'dd/mm/yyyy',
                    onSelect: function (dates) {
                        if (dates && dates[0]) {
                            var formatted = ce.formatDate('dd/mm/yyyy', dates[0]);
                            try { $el.calendarsPicker('hide'); } catch (ex) {}
                            $scope.$applyAsync(function () {
                                $scope.dischargeSummaryForm[fieldKey] = formatted;
                                $scope.markDischargeSummaryDirty();
                            });
                        }
                    }
                });
            }, 150);
        };

        var loadIcd11Diseases = function () {
            if ($rootScope.icd11Data && $rootScope.icd11Data.length) {
                return $q.when($rootScope.icd11Data);
            }
            return $http.get('../i18n/clinical/icd11_data.json', { cache: true }).then(function (resp) {
                $rootScope.icd11Data = Array.isArray(resp.data) ? resp.data : [];
                return $rootScope.icd11Data;
            }).catch(function () {
                return $http.get('i18n/clinical/icd11_data.json', { cache: true }).then(function (resp2) {
                    $rootScope.icd11Data = Array.isArray(resp2.data) ? resp2.data : [];
                    return $rootScope.icd11Data;
                }).catch(function () { return []; });
            });
        };

        var DISCHARGE_SUMMARY_CONCEPT_UUID = 'd5c4a700-2026-4d15-8b10-000000000001';
        $scope.dischargeSummary = null;
        $scope.clinicalDischargeSaving = false;
        $scope.clinicalDischargeSaved = false;
        $scope.clinicalDischargeSaveMsg = '';
        $scope.clinicalDischargeSaveErr = '';
        $scope.clinicalDischargeObsUuid = null;
        $scope.clinicalDischargeVisitUuid = null;
        var nowTime = formatTime12h(new Date());
        $scope.dischargeSummaryForm = {
            admissionDate: '',
            admissionTime: '09:00',
            admissionAmPm: 'AM',
            dischargeDate: formatEthFromDate(new Date()),
            dischargeTime: nowTime.time,
            dischargeAmPm: nowTime.ampm,
            admissionDiagnosis: '',
            dischargeDiagnosis: '',
            hospitalCourse: '',
            proceduresAndTreatment: '',
            investigationsSummary: '',
            conditionAtDischarge: 'Improved',
            dischargeMedications: '',
            followUpPlan: '',
            followUpDate: '',
            followUpTime: '09:00',
            followUpAmPm: 'AM'
        };

        $scope.icd11Search = { admission: '', discharge: '' };
        $scope.icd11DropdownOpen = { admission: false, discharge: false };
        $scope.icd11Matches = { admission: [], discharge: [] };

        $scope.openIcd11Dropdown = function (field) {
            $scope.icd11DropdownOpen[field] = true;
            $scope.filterIcd11(field);
        };

        $scope.filterIcd11 = function (field) {
            var q = ($scope.icd11Search[field] || '').toLowerCase().trim();
            var list = $rootScope.icd11Data || [];
            var out = [];
            for (var i = 0; i < list.length && out.length < 50; i++) {
                var item = list[i];
                if (!item || !item.name) continue;
                if (!q || (item.code && item.code.toLowerCase().indexOf(q) !== -1) || item.name.toLowerCase().indexOf(q) !== -1 || ((item.code + ' - ' + item.name).toLowerCase().indexOf(q) !== -1)) {
                    out.push(item);
                }
            }
            $scope.icd11Matches[field] = out;
        };

        $scope.selectIcd11 = function (field, item) {
            var val = (item.code ? (item.code + ' - ') : '') + item.name;
            if (field === 'admission') {
                $scope.dischargeSummaryForm.admissionDiagnosis = val;
            } else {
                $scope.dischargeSummaryForm.dischargeDiagnosis = val;
            }
            $scope.icd11Search[field] = val;
            $scope.icd11DropdownOpen[field] = false;
            $scope.markDischargeSummaryDirty();
        };

        $scope.clearIcd11 = function (field) {
            if (field === 'admission') {
                $scope.dischargeSummaryForm.admissionDiagnosis = '';
            } else {
                $scope.dischargeSummaryForm.dischargeDiagnosis = '';
            }
            $scope.icd11Search[field] = '';
            $scope.icd11DropdownOpen[field] = false;
            $scope.markDischargeSummaryDirty();
        };

        $scope.blurIcd11 = function (field) {
            setTimeout(function () {
                $scope.$applyAsync(function () {
                    $scope.icd11DropdownOpen[field] = false;
                    var selectedVal = field === 'admission' ? $scope.dischargeSummaryForm.admissionDiagnosis : $scope.dischargeSummaryForm.dischargeDiagnosis;
                    $scope.icd11Search[field] = selectedVal || '';
                });
            }, 180);
        };

        $scope.markDischargeSummaryDirty = function () {
            $scope.clinicalDischargeSaved = false;
            $scope.clinicalDischargeSaveMsg = '';
            $scope.clinicalDischargeSaveErr = '';
        };

        $scope.saveDischargeSummary = function (silent) {
            $scope.clinicalDischargeSaveMsg = '';
            $scope.clinicalDischargeSaveErr = '';
            var f = $scope.dischargeSummaryForm || {};
            var hasContent = !!(f.dischargeDiagnosis || f.admissionDiagnosis || f.hospitalCourse || f.proceduresAndTreatment || f.investigationsSummary || f.dischargeMedications || f.followUpPlan);
            if (!hasContent) {
                if (!silent) {
                    $scope.clinicalDischargeSaveErr = 'Please select a Discharge Diagnosis or enter Hospital Course before saving.';
                }
                return $q.when(false);
            }
            var ptUuid = $scope.patientUuid || ($scope.patient && $scope.patient.uuid);
            if (!ptUuid) {
                if (!silent) $scope.clinicalDischargeSaveErr = 'Patient UUID not available.';
                return $q.when(false);
            }
            var vs = $scope.$parent && $scope.$parent.visitSummary;
            var wardName = (vs && vs.admissionDetails && vs.admissionDetails.currentWard) || '';
            var visitUuid = $scope.clinicalDischargeVisitUuid || (vs && vs.uuid) || '';
            var userDisplay = ($rootScope.currentUser && (($rootScope.currentUser.person && $rootScope.currentUser.person.display) || $rootScope.currentUser.username)) || '';
            var fmtDT = function (dtStr, tmStr, ap) {
                if (!dtStr) return '';
                return tmStr ? (dtStr + ' ' + tmStr + ' ' + (ap || 'AM')) : dtStr;
            };
            var payload = {
                version: 1,
                visitUuid: visitUuid,
                wardName: wardName,
                admissionDate: fmtDT(f.admissionDate, f.admissionTime, f.admissionAmPm),
                admissionDateEth: f.admissionDate || '',
                admissionTime: f.admissionTime || '',
                admissionAmPm: f.admissionAmPm || 'AM',
                dischargeDate: fmtDT(f.dischargeDate || formatEthFromDate(new Date()), f.dischargeTime, f.dischargeAmPm),
                dischargeDateEth: f.dischargeDate || formatEthFromDate(new Date()),
                dischargeTime: f.dischargeTime || '',
                dischargeAmPm: f.dischargeAmPm || 'AM',
                admissionDiagnosis: f.admissionDiagnosis || '',
                dischargeDiagnosis: f.dischargeDiagnosis || '',
                hospitalCourse: f.hospitalCourse || '',
                proceduresAndTreatment: f.proceduresAndTreatment || '',
                investigationsSummary: f.investigationsSummary || '',
                conditionAtDischarge: f.conditionAtDischarge || 'Improved',
                dischargeMedications: f.dischargeMedications || '',
                followUpPlan: f.followUpPlan || '',
                followUpDate: fmtDT(f.followUpDate, f.followUpTime, f.followUpAmPm),
                followUpDateEth: f.followUpDate || '',
                followUpTime: f.followUpTime || '',
                followUpAmPm: f.followUpAmPm || 'AM',
                savedBy: userDisplay,
                savedAt: new Date().toISOString()
            };
            $scope.clinicalDischargeSaving = true;
            var req;
            if ($scope.clinicalDischargeObsUuid) {
                req = $http.post('/openmrs/ws/rest/v1/obs/' + encodeURIComponent($scope.clinicalDischargeObsUuid), {
                    obsDatetime: new Date().toISOString(),
                    value: JSON.stringify(payload)
                }, { withCredentials: true });
            } else {
                var obsBody = {
                    person: ptUuid,
                    concept: DISCHARGE_SUMMARY_CONCEPT_UUID,
                    obsDatetime: new Date().toISOString(),
                    value: JSON.stringify(payload)
                };
                if (consultation && consultation.encounterUuid) {
                    obsBody.encounter = consultation.encounterUuid;
                }
                req = $http.post('/openmrs/ws/rest/v1/obs', obsBody, { withCredentials: true });
            }
            return req.then(function (resp) {
                if (resp && resp.data && resp.data.uuid) {
                    $scope.clinicalDischargeObsUuid = resp.data.uuid;
                }
                $scope.clinicalDischargeSaving = false;
                $scope.clinicalDischargeSaved = true;
                $scope.clinicalDischargeSaveMsg = 'Discharge Summary saved and added to Patient Dashboard!';
                $rootScope.$broadcast('bahmni:dischargeSummaryUpdated', { patientUuid: ptUuid });
                return true;
            }).catch(function (err) {
                $scope.clinicalDischargeSaving = false;
                $scope.clinicalDischargeSaveErr = (err && err.data && err.data.error && err.data.error.message) || 'Failed to save Discharge Summary.';
                return false;
            });
        };

        $scope.$watch('dispositionCode', function (newCode) {
            $scope.dischargeSummary = null;
            if (newCode === 'APPOINTMENT') {
                loadAppointmentMeta();
            }
            if (!newCode || !$scope.patient || !$scope.patient.uuid) {
                return;
            }
            var dispObj = _.find($scope.dispositionActions || [], function (d) { return d.code === newCode; });
            var dispName = (dispObj && (dispObj.name || dispObj.code)) || newCode;
            if (dispName && dispName.toUpperCase().indexOf('DISCHARGE') !== -1) {
                loadIcd11Diseases();
                initEthDatePicker('dsAdmDate', 'admissionDate');
                initEthDatePicker('dsDisDate', 'dischargeDate');
                initEthDatePicker('dsFollowUpDate', 'followUpDate');
                var vs = $scope.$parent && $scope.$parent.visitSummary;
                if (!$scope.dischargeSummaryForm.admissionDate && vs) {
                    var admDt = (vs.admissionDetails && vs.admissionDetails.startDateTime) || vs.startDateTime;
                    if (admDt) {
                        var admJs = new Date(admDt);
                        $scope.dischargeSummaryForm.admissionDate = formatEthFromDate(admJs);
                        var admT = formatTime12h(admJs);
                        $scope.dischargeSummaryForm.admissionTime = admT.time;
                        $scope.dischargeSummaryForm.admissionAmPm = admT.ampm;
                    }
                }
                if (!$scope.dischargeSummaryForm.dischargeDate) {
                    $scope.dischargeSummaryForm.dischargeDate = formatEthFromDate(new Date());
                }
                $http.get('/openmrs/ws/rest/v1/visit', {
                    params: { patient: $scope.patient.uuid, includeInactive: false, v: 'custom:(uuid)' },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).then(function (vResp) {
                    var visits = (vResp.data && vResp.data.results) || [];
                    if (visits.length) {
                        $scope.clinicalDischargeVisitUuid = visits[0].uuid;
                        return $http.post('/billing-bridge/api/admission-deposit/discharge-summary', {
                            visit_uuid: visits[0].uuid,
                            patient_uuid: $scope.patient.uuid
                        }, { headers: { 'Disable-Error-Interceptor': 'true' } });
                    }
                }).then(function (sumResp) {
                    if (sumResp && sumResp.data) {
                        $scope.dischargeSummary = sumResp.data;
                    }
                }).catch(function () {});

                $http.get('/openmrs/ws/rest/v1/obs', {
                    params: {
                        patient: $scope.patient.uuid,
                        concept: DISCHARGE_SUMMARY_CONCEPT_UUID,
                        v: 'custom:(uuid,obsDatetime,value,encounter:(uuid,visit:(uuid)))',
                        limit: 5
                    },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).then(function (obsResp) {
                    var results = (obsResp.data && obsResp.data.results) || [];
                    var activeVisitUuid = $scope.clinicalDischargeVisitUuid || (vs && vs.uuid) || '';
                    var match = _.find(results, function (o) {
                        if (!o || o.voided || !o.value) return false;
                        try {
                            var p = JSON.parse(o.value);
                            if (activeVisitUuid && p.visitUuid === activeVisitUuid) return true;
                            var encVisit = o.encounter && o.encounter.visit && o.encounter.visit.uuid;
                            return !!(activeVisitUuid && encVisit === activeVisitUuid);
                        } catch (e) { return false; }
                    });
                    if (match) {
                        var parsed = JSON.parse(match.value);
                        $scope.clinicalDischargeObsUuid = match.uuid;
                        $scope.dischargeSummaryForm = angular.extend({}, $scope.dischargeSummaryForm, parsed);
                        if (parsed.admissionDateEth) $scope.dischargeSummaryForm.admissionDate = parsed.admissionDateEth;
                        if (parsed.dischargeDateEth) $scope.dischargeSummaryForm.dischargeDate = parsed.dischargeDateEth;
                        if (parsed.followUpDateEth !== undefined) $scope.dischargeSummaryForm.followUpDate = parsed.followUpDateEth;
                        $scope.icd11Search.admission = $scope.dischargeSummaryForm.admissionDiagnosis || '';
                        $scope.icd11Search.discharge = $scope.dischargeSummaryForm.dischargeDiagnosis || '';
                        $scope.clinicalDischargeSaved = true;
                    }
                }).catch(function () {});
            }
        });

        var saveDispositions = function () {
            if ($scope.dispositionCode === 'APPOINTMENT' && !$scope.apptSaved && $scope.apptForm && $scope.apptForm.service) {
                $scope.saveDispositionAppointment();
            }
            if ($scope.dispositionCode === 'LEAVING_AGAINST' && !$scope.lamaSaved) {
                $scope.saveLamaForm();
            }
            if ($scope.dispositionCode && $scope.dispositionCode.toUpperCase().indexOf('DISCHARGE') !== -1 && !$scope.clinicalDischargeSaved) {
                $scope.saveDischargeSummary(true);
            }
            var selectedDisposition = getSelectedDisposition();
            if (selectedDisposition) {
                consultation.disposition = selectedDisposition;
            } else {
                if (consultation.disposition) {
                    consultation.disposition.voided = true;
                    consultation.disposition.voidReason = "Cancelled during encounter";
                }
            }
        };

        var onPreSaveDisposition = function () {
            saveDispositions();
            var selectedDisposition = consultation.disposition;
            if (selectedDisposition && !selectedDisposition.voided && $scope.patient && $scope.patient.uuid) {
                var dispCode = (selectedDisposition.code || $scope.dispositionCode || '').toUpperCase();
                if (dispCode.indexOf('ADMIT') !== -1) {
                    $http.get('/openmrs/ws/rest/v1/visit', {
                        params: { patient: $scope.patient.uuid, includeInactive: false, v: 'custom:(uuid)' },
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    }).then(function (vResp) {
                        var visits = (vResp.data && vResp.data.results) || [];
                        if (visits.length) {
                            return $http.post('/billing-bridge/api/admission-deposit/initiate', {
                                patient_uuid: $scope.patient.uuid,
                                patient_name: $scope.patient.name,
                                patient_identifier: $scope.patient.identifier,
                                visit_uuid: visits[0].uuid,
                                ward_name: ($scope.admissionWard && $scope.admissionWard.value) || 'Inpatient Ward'
                            }, { headers: { 'Disable-Error-Interceptor': 'true' } });
                        }
                    }).catch(function () {});
                }
            }
        };

        $scope.consultation.validateDisposition = function () {
            var code = ($scope.dispositionCode || '').toUpperCase();
            if (!code) { return null; }
            if (code === 'ADMIT' && !($scope.admissionWard && $scope.admissionWard.value)) {
                return 'Incomplete Disposition: Please select an Admission Ward before saving.';
            }
            if (code === 'REFER' && (!($scope.refers && $scope.refers.value) || !($scope.reasonForReferral && $scope.reasonForReferral.value))) {
                return 'Incomplete Disposition: Please select a Referral Facility and enter a Reason for Referral before saving.';
            }
            if (code === 'LINK' && !($scope.linkageVisitType && $scope.linkageVisitType.value) && !($scope.suggestedProvider && $scope.suggestedProvider.value)) {
                return 'Incomplete Disposition: Please select an OPD or Physician for Patient Linkage before saving.';
            }
            return null;
        };

        $scope.consultation.preSaveHandler.register("dispositionSaveHandlerKey", onPreSaveDisposition);
        $scope.$on('$destroy', saveDispositions);
    }]);
