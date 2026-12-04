'use strict';

angular.module('bahmni.clinical')
    .controller('CertificateController', [
        '$scope', '$rootScope', '$http', '$q', '$stateParams', '$window', '$filter',
        'appService', 'observationsService', 'diagnosisService', 'locationService',
        'sessionService', 'messagingService', 'spinner', 'printer', 'ethiopianGregorianService',
        function ($scope, $rootScope, $http, $q, $stateParams, $window, $filter,
                  appService, observationsService, diagnosisService, locationService,
                  sessionService, messagingService, spinner, printer, ethiopianGregorianService) {

            var H = window.BahmniCertificateHelper;
            var CERT_CONCEPT_UUID = H.CONCEPT_UUID;

            $scope.certTypes = H.TYPES;
            $scope.selectedType = 'sick_leave';
            $scope.savedCertificates = [];
            $scope.auditLogEntries = [];
            $scope.loadingList = false;
            $scope.saving = false;
            $scope.editingObsUuid = null;
            $scope.editingCreatedAt = null;
            $scope.editingCreatedBy = null;
            $scope.editingAuditLog = [];
            $scope.isDirty = false;
            $scope.hospitalInfo = {
                name: 'BORU MEDA GENERAL HOSPITAL',
                address: 'South Wollo Zone, Amhara Region',
                phone: '',
                logo: '../images/bahmniLogo.png'
            };

            $scope.fitnessSystemsMeta = H.FITNESS_SYSTEMS;
            $scope.fitnessLabsMeta = H.FITNESS_LABS;

            var getActiveVisitUuid = function () {
                if ($scope.visitHistory && $scope.visitHistory.activeVisit && $scope.visitHistory.activeVisit.uuid) {
                    return $scope.visitHistory.activeVisit.uuid;
                }
                if ($scope.consultation && $scope.consultation.visitUuid) {
                    return $scope.consultation.visitUuid;
                }
                return $stateParams.visitUuid || null;
            };

            var getCurrentUserFullName = function () {
                var u = $rootScope.currentUser;
                var person = u && u.person;
                if (person) {
                    var pn = person.preferredName || (person.names && person.names[0]);
                    if (pn) {
                        var parts = [pn.givenName, pn.middleName, pn.familyName].filter(function (v) {
                            return !!(v && String(v).trim());
                        });
                        if (parts.length > 0) return parts.join(' ');
                    }
                    if (person.display && String(person.display).trim()) {
                        return String(person.display).trim();
                    }
                }
                if ($rootScope.currentProvider && $rootScope.currentProvider.name && String($rootScope.currentProvider.name).trim()) {
                    return String($rootScope.currentProvider.name).trim();
                }
                return (u && (u.display || u.username)) || 'Attending Clinician';
            };

            var getCurrentClinicianName = function () {
                return getCurrentUserFullName();
            };

            var formatPatientAddress = function () {
                var addr = ($scope.patient && $scope.patient.address) ? $scope.patient.address : {};
                var parts = [addr.cityVillage, addr.address2 ? ('P.O. ' + addr.address2) : '', addr.countyDistrict, addr.stateProvince]
                    .filter(function (v) { return !!(v && String(v).trim()); });
                return parts.join(', ');
            };

            var computeAgeParts = function () {
                var out = { years: '', months: '', days: '', hours: '' };
                if (!$scope.patient) return out;
                if ($scope.patient.birthdate) {
                    var dob = isoToDateObj($scope.patient.birthdate);
                    var now = new Date();
                    if (dob && !isNaN(dob.getTime()) && now >= dob) {
                        var y = now.getFullYear() - dob.getFullYear();
                        var m = now.getMonth() - dob.getMonth();
                        var d = now.getDate() - dob.getDate();
                        if (d < 0) {
                            m -= 1;
                            var prevMonthDays = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
                            d += prevMonthDays;
                        }
                        if (m < 0) {
                            y -= 1;
                            m += 12;
                        }
                        out.years = String(y);
                        out.months = String(m);
                        out.days = String(d);
                        return out;
                    }
                }
                if ($scope.patient.age !== undefined && $scope.patient.age !== null && $scope.patient.age !== '') {
                    out.years = String($scope.patient.age);
                }
                return out;
            };

            var formatPatientAge = function () {
                if (!$scope.patient) return '';
                if ($scope.patient.birthdate) {
                    return $filter('dateToAge')($scope.patient.birthdate);
                }
                return $scope.patient.age ? ($scope.patient.age + ' Years') : '';
            };

            var generateCertNumber = function (type) {
                var prefixMap = {
                    sick_leave: 'MC',
                    medical_fitness: 'MF',
                    death: 'DN',
                    birth: 'BN',
                    general: 'GC'
                };
                var d = new Date();
                var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
                var stamp = d.getFullYear().toString().slice(-2) + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
                return (prefixMap[type] || 'CT') + '-' + stamp;
            };

            var dateObjToIso = function (d) {
                if (!d) return '';
                if (typeof d === 'string') return d;
                if (d instanceof Date && !isNaN(d.getTime())) {
                    var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
                    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
                }
                return '';
            };

            var isoToDateObj = function (iso) {
                if (!iso) return null;
                if (iso instanceof Date) return iso;
                var m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (m) {
                    return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
                }
                var d = new Date(iso);
                return isNaN(d.getTime()) ? null : d;
            };

            $scope.formatDualDate = function (val) {
                return H.formatDualDate(val, $filter);
            };

            var loadHospitalHeader = function () {
                return H.loadBranding($http).then(function (branding) {
                    $scope.hospitalInfo = branding;
                    if ($scope.cert && $scope.cert.data) {
                        $scope.cert.data.facilityName = branding.name;
                        $scope.cert.data.region = $scope.cert.data.region || branding.region;
                        $scope.cert.data.zone = $scope.cert.data.zone || branding.zone;
                        $scope.cert.data.woreda = $scope.cert.data.woreda || branding.woreda;
                        $scope.cert.data.town = $scope.cert.data.town || branding.woreda;
                        $scope.cert.data.telephone = $scope.cert.data.telephone || branding.phone;
                        $scope.cert.data.birthFacilityName = branding.name;
                        $scope.cert.data.birthFacilityRegion = branding.region;
                        $scope.cert.data.birthFacilityZone = branding.zone;
                        $scope.cert.data.birthFacilityWoreda = branding.woreda;
                    }
                });
            };

            var createBlankCert = function (type) {
                var today = new Date();
                var clinName = getCurrentClinicianName();
                var ptAddr = formatPatientAddress();
                var ptAddrObj = ($scope.patient && $scope.patient.address) ? $scope.patient.address : {};
                var ageParts = computeAgeParts();
                var activeVisit = ($scope.visitHistory && $scope.visitHistory.activeVisit) ? $scope.visitHistory.activeVisit : null;
                var activeDept = (activeVisit && activeVisit.visitType && activeVisit.visitType.display) ? activeVisit.visitType.display : 'OPD';
                var activeWard = (activeVisit && activeVisit.location && activeVisit.location.display) ? activeVisit.location.display : activeDept;
                var base = {
                    type: type,
                    certificateNumber: generateCertNumber(type),
                    issueDateObj: today,
                    data: {
                        addressPhone: ptAddr,
                        clinicianName: clinName,
                        qualification: 'MD',
                        licenseNo: '',
                        department: activeDept,
                        examinedDateObj: today,
                        admittedFromObj: null,
                        admittedToObj: null,
                        diagnosisImpression: '',
                        medicalStatus: 'UNFIT',
                        restDays: '',
                        leaveFromObj: today,
                        leaveToObj: null,
                        returnDateObj: null,
                        remarks: '',
                        // Medical Fitness
                        nationalId: '',
                        employer: '',
                        position: '',
                        assessmentType: 'Pre-Employment',
                        assessmentOther: '',
                        height: '',
                        weight: '',
                        bmi: '',
                        bp: '',
                        pulse: '',
                        temp: '',
                        spo2: '',
                        fitnessSystems: H.defaultSystemsMap(),
                        fitnessLabs: H.defaultLabsMap(),
                        clinicalNarrative: '',
                        fitnessResult: 'FIT',
                        reevaluateDateObj: null,
                        restrictionsValidity: 'Valid for 90 days from issue date',
                        // Death Notification (MOH / WHO Standard)
                        serialNumber: generateCertNumber('death'),
                        facilityName: $scope.hospitalInfo.name,
                        region: $scope.hospitalInfo.region || 'Amhara',
                        zone: $scope.hospitalInfo.zone || 'South Wollo',
                        woreda: $scope.hospitalInfo.woreda || 'Dessie',
                        town: $scope.hospitalInfo.woreda || 'Dessie',
                        telephone: $scope.hospitalInfo.phone || '',
                        deceasedName: ($scope.patient && $scope.patient.name) ? $scope.patient.name : '',
                        deceasedSex: ($scope.patient && $scope.patient.gender === 'F') ? 'Female' : (($scope.patient && $scope.patient.gender === 'M') ? 'Male' : ''),
                        ageYears: ageParts.years,
                        ageMonths: ageParts.months,
                        ageDays: ageParts.days,
                        ageHours: ageParts.hours,
                        deathDobObj: ($scope.patient && $scope.patient.birthdate) ? isoToDateObj($scope.patient.birthdate) : null,
                        faydaId: '',
                        nationality: 'Ethiopian',
                        deceasedRegion: ptAddrObj.stateProvince || ($scope.hospitalInfo.region || 'Amhara'),
                        deceasedZone: ptAddrObj.countyDistrict || '',
                        deceasedWoreda: ptAddrObj.cityVillage || '',
                        kebele: '',
                        houseNumber: ptAddrObj.address2 || '',
                        dateOfDeathObj: today,
                        deathTime: '',
                        deathTimePeriod: 'AM',
                        placeOfDeath: 'Hospital',
                        wardUnit: activeWard,
                        mannerOfDeath: 'Natural',
                        immediateCause: '',
                        immediateInterval: '',
                        immediateIcd: '',
                        causeB: '',
                        causeBInterval: '',
                        causeBIcd: '',
                        causeC: '',
                        causeCInterval: '',
                        causeCIcd: '',
                        underlyingCause: '',
                        underlyingInterval: '',
                        underlyingIcd: '',
                        otherConditions: '',
                        otherConditionsInterval: '',
                        otherConditionsIcd: '',
                        surgeryWithin4Weeks: 'No',
                        autopsyPerformed: 'No',
                        femalePregnancyStatus: 'N/A',
                        declaredByName: clinName,
                        declaredByQualification: 'MD / Specialist',
                        approvedBy: '',
                        nextOfKin: '',
                        // Birth Notification (MOH Standard)
                        newbornName: ($scope.patient && $scope.patient.name) ? ('Baby of ' + $scope.patient.name) : '',
                        newbornSex: 'Male',
                        birthPlurality: 'Single',
                        birthDateObj: today,
                        birthTime: '',
                        birthTimePeriod: 'AM',
                        birthWeightGrams: '',
                        apgar1: '',
                        apgar5: '',
                        deliveryMode: 'SVD',
                        birthOutcome: 'Live Birth',
                        birthFacilityName: $scope.hospitalInfo.name,
                        birthFacilityType: 'Hospital',
                        birthFacilityRegion: 'Amhara',
                        birthFacilityZone: 'South Wollo Zone',
                        birthFacilityWoreda: 'Dessie',
                        birthFacilityKebele: '',
                        gestationalAgeWeeks: '',
                        motherName: ($scope.patient && $scope.patient.gender === 'F' && $scope.patient.name) ? $scope.patient.name : '',
                        motherNationality: 'Ethiopian',
                        motherFaydaId: '',
                        motherPhone: '',
                        motherRegion: 'Amhara',
                        motherZone: ($scope.patient && $scope.patient.address && $scope.patient.address.countyDistrict) ? $scope.patient.address.countyDistrict : '',
                        motherWoreda: ($scope.patient && $scope.patient.address && $scope.patient.address.cityVillage) ? $scope.patient.address.cityVillage : '',
                        motherKebele: '',
                        motherHouseNo: ($scope.patient && $scope.patient.address && $scope.patient.address.address2) ? $scope.patient.address.address2 : '',
                        fatherName: '',
                        fatherAge: '',
                        fatherNationality: 'Ethiopian',
                        fatherFaydaId: '',
                        fatherPhone: '',
                        fatherRegion: 'Amhara',
                        fatherZone: '',
                        fatherWoreda: '',
                        fatherKebele: '',
                        fatherHouseNo: '',
                        attendantName: clinName,
                        approvedBy: '',
                        // General
                        customTitle: 'MEDICAL CERTIFICATE',
                        recipientPurpose: 'To Whom It May Concern',
                        clinicalStatement: '',
                        recommendations: ''
                    }
                };
                if ($scope.patient && $scope.patient.gender === 'F' && type === 'birth') {
                    base.data.motherAge = formatPatientAge();
                }
                return base;
            };

            $scope.cert = createBlankCert('sick_leave');

            $scope.markDirty = function () {
                $scope.isDirty = true;
            };

            $scope.selectType = function (type) {
                $scope.selectedType = type;
                if (!$scope.editingObsUuid) {
                    $scope.cert = createBlankCert(type);
                    if (type === 'sick_leave' || type === 'medical_fitness' || type === 'general' || type === 'death') {
                        $scope.prefillFromVisit(true);
                    }
                } else {
                    $scope.cert.type = type;
                }
                $scope.isDirty = false;
            };

            $scope.newCertificate = function () {
                $scope.editingObsUuid = null;
                $scope.editingCreatedAt = null;
                $scope.editingCreatedBy = null;
                $scope.editingAuditLog = [];
                $scope.cert = createBlankCert($scope.selectedType);
                $scope.prefillFromVisit(true);
                $scope.isDirty = false;
            };

            $scope.onRestDaysOrLeaveFromChange = function () {
                $scope.markDirty();
                var days = parseInt($scope.cert.data.restDays, 10);
                var start = $scope.cert.data.leaveFromObj;
                if (!isNaN(days) && days > 0 && start instanceof Date && !isNaN(start.getTime())) {
                    var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (days - 1));
                    var ret = new Date(start.getFullYear(), start.getMonth(), start.getDate() + days);
                    $scope.cert.data.leaveToObj = end;
                    $scope.cert.data.returnDateObj = ret;
                }
            };

            $scope.updateBmi = function () {
                $scope.markDirty();
                var h = parseFloat($scope.cert.data.height);
                var w = parseFloat($scope.cert.data.weight);
                if (h > 0 && w > 0) {
                    var hm = h / 100;
                    $scope.cert.data.bmi = (w / (hm * hm)).toFixed(1);
                }
            };

            var findLatestConceptVal = function (obsList, names) {
                var targetSet = {};
                names.forEach(function (n) { targetSet[n.toLowerCase()] = true; });
                var queue = obsList.slice();
                while (queue.length > 0) {
                    var o = queue.shift();
                    if (!o) continue;
                    var cName = (o.concept && (o.concept.name || o.concept.shortName)) ? String(o.concept.name || o.concept.shortName).toLowerCase() : '';
                    var sName = (o.concept && o.concept.shortName) ? String(o.concept.shortName).toLowerCase() : '';
                    if ((targetSet[cName] || targetSet[sName]) && o.value !== null && o.value !== undefined && o.value !== '') {
                        return (typeof o.value === 'object') ? (o.value.shortName || o.value.name || o.value.display || '') : o.value;
                    }
                    if (o.groupMembers && o.groupMembers.length > 0) {
                        queue = queue.concat(o.groupMembers);
                    }
                }
                return '';
            };

            $scope.prefillFromVisit = function (silent) {
                if (!$scope.patient || !$scope.patient.uuid) return;
                var visitUuid = getActiveVisitUuid();
                var diagPromise = diagnosisService.getDiagnoses($scope.patient.uuid, visitUuid).catch(function () { return { data: [] }; });
                var obsPromise = observationsService.fetch(
                    $scope.patient.uuid,
                    ['Systolic BP', 'Diastolic BP', 'Systolic', 'Diastolic', 'Pulse', 'Temperature', 'SPO2 Numeric', 'SPO2', 'Weight in KG', 'WEIGHT', 'Height', 'HEIGHT'],
                    'latest',
                    1,
                    visitUuid,
                    null,
                    null
                ).catch(function () { return { data: [] }; });

                $q.all([diagPromise, obsPromise]).then(function (res) {
                    var diags = (res[0].data || []).filter(function (d) { return !d.voided; });
                    if (diags.length > 0) {
                        var diagText = diags.map(function (d) {
                            return (d.codedAnswer && d.codedAnswer.name) ? d.codedAnswer.name : (d.freeTextAnswer || '');
                        }).filter(Boolean).join(', ');
                        if (diagText) {
                            if ($scope.cert.type === 'sick_leave' && !$scope.cert.data.diagnosisImpression) {
                                $scope.cert.data.diagnosisImpression = diagText;
                            }
                            if ($scope.cert.type === 'general' && !$scope.cert.data.clinicalStatement) {
                                $scope.cert.data.clinicalStatement = 'Diagnosis / Clinical Impression: ' + diagText;
                            }
                            if ($scope.cert.type === 'death' && !$scope.cert.data.underlyingCause) {
                                $scope.cert.data.underlyingCause = diagText;
                            }
                        }
                    }

                    var obsList = res[1].data || [];
                    if ($scope.cert.type === 'medical_fitness' && obsList.length > 0) {
                        var sys = findLatestConceptVal(obsList, ['Systolic BP', 'Systolic']);
                        var dia = findLatestConceptVal(obsList, ['Diastolic BP', 'Diastolic']);
                        var pulse = findLatestConceptVal(obsList, ['Pulse']);
                        var temp = findLatestConceptVal(obsList, ['Temperature']);
                        var spo2 = findLatestConceptVal(obsList, ['SPO2 Numeric', 'SPO2']);
                        var wt = findLatestConceptVal(obsList, ['Weight in KG', 'WEIGHT']);
                        var ht = findLatestConceptVal(obsList, ['Height', 'HEIGHT']);
                        if ((sys || dia) && !$scope.cert.data.bp) $scope.cert.data.bp = (sys || '') + '/' + (dia || '');
                        if (pulse && !$scope.cert.data.pulse) $scope.cert.data.pulse = String(pulse);
                        if (temp && !$scope.cert.data.temp) $scope.cert.data.temp = String(temp);
                        if (spo2 && !$scope.cert.data.spo2) $scope.cert.data.spo2 = String(spo2);
                        if (wt && !$scope.cert.data.weight) $scope.cert.data.weight = String(wt);
                        if (ht && !$scope.cert.data.height) $scope.cert.data.height = String(ht);
                        $scope.updateBmi();
                    }
                    if (!silent) {
                        messagingService.showMessage('info', 'Pre-filled available visit vitals and diagnosis.');
                    }
                });
            };

            var buildPayload = function () {
                var c = angular.copy($scope.cert);
                c.issueDate = dateObjToIso(c.issueDateObj) || dateObjToIso(new Date());
                delete c.issueDateObj;
                c.data.examinedDate = dateObjToIso(c.data.examinedDateObj);
                c.data.admittedFrom = dateObjToIso(c.data.admittedFromObj);
                c.data.admittedTo = dateObjToIso(c.data.admittedToObj);
                c.data.leaveFrom = dateObjToIso(c.data.leaveFromObj);
                c.data.leaveTo = dateObjToIso(c.data.leaveToObj);
                c.data.returnDate = dateObjToIso(c.data.returnDateObj);
                c.data.reevaluateDate = dateObjToIso(c.data.reevaluateDateObj);
                c.data.dateOfDeath = dateObjToIso(c.data.dateOfDeathObj);
                c.data.deathDob = dateObjToIso(c.data.deathDobObj);
                c.data.birthDate = dateObjToIso(c.data.birthDateObj);
                delete c.data.examinedDateObj;
                delete c.data.admittedFromObj;
                delete c.data.admittedToObj;
                delete c.data.leaveFromObj;
                delete c.data.leaveToObj;
                delete c.data.returnDateObj;
                delete c.data.reevaluateDateObj;
                delete c.data.dateOfDeathObj;
                delete c.data.deathDobObj;
                delete c.data.birthDateObj;

                var nowIso = new Date().toISOString();
                var actorName = getCurrentUserFullName();
                var isUpdate = !!$scope.editingObsUuid;
                var createdAt = isUpdate ? ($scope.editingCreatedAt || nowIso) : nowIso;
                var createdBy = isUpdate ? ($scope.editingCreatedBy || actorName) : actorName;
                var typeLabel = H.getTypeLabel(c.type, c.data && c.data.customTitle);

                var payloadObj = {
                    version: 1,
                    type: c.type,
                    typeLabel: typeLabel,
                    certificateNumber: c.certificateNumber,
                    issueDate: c.issueDate,
                    createdAt: createdAt,
                    createdBy: createdBy,
                    savedAt: nowIso,
                    issuedBy: c.data.clinicianName || actorName,
                    hospitalName: $scope.hospitalInfo.name,
                    hospitalAddress: $scope.hospitalInfo.address,
                    hospitalPhone: $scope.hospitalInfo.phone,
                    patient: {
                        uuid: $scope.patient.uuid,
                        name: $scope.patient.name,
                        identifier: $scope.patient.identifier,
                        gender: $scope.patient.gender,
                        ageDisplay: formatPatientAge(),
                        address: formatPatientAddress()
                    },
                    data: c.data
                };

                var history = isUpdate ? angular.copy($scope.editingAuditLog || []) : [];
                if (isUpdate && history.length === 0) {
                    history.push({
                        action: 'Created',
                        by: createdBy,
                        at: createdAt,
                        certificateNumber: c.certificateNumber,
                        typeLabel: typeLabel,
                        details: H.summarizeCertificate(payloadObj, $filter)
                    });
                }
                history.push({
                    action: isUpdate ? 'Edited' : 'Created',
                    by: actorName,
                    at: nowIso,
                    certificateNumber: c.certificateNumber,
                    typeLabel: typeLabel,
                    details: H.summarizeCertificate(payloadObj, $filter)
                });
                payloadObj.auditLog = history;
                return payloadObj;
            };

            $scope.loadSavedCertificates = function () {
                if (!$scope.patient || !$scope.patient.uuid) return $q.when();
                $scope.loadingList = true;
                return $http.get('/openmrs/ws/rest/v1/obs', {
                    params: {
                        patient: $scope.patient.uuid,
                        concept: CERT_CONCEPT_UUID,
                        v: 'custom:(uuid,obsDatetime,voided,value,creator:(display,person:(display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                    },
                    withCredentials: true
                }).then(function (resp) {
                    $scope.loadingList = false;
                    var raw = (resp.data && resp.data.results) || [];
                    var visitUuid = getActiveVisitUuid();
                    $scope.savedCertificates = H.parseObsList(raw, visitUuid, $filter);
                    $scope.auditLogEntries = H.parseAuditLog(raw, $filter);
                }).catch(function () {
                    $scope.loadingList = false;
                });
            };

            $scope.saveCertificate = function (andPrint) {
                if (!$scope.patient || !$scope.patient.uuid) {
                    messagingService.showMessage('error', 'No patient selected.');
                    return $q.reject();
                }
                if ($scope.editingObsUuid && $scope.editingCreatedAt && H.getLockInfo($scope.editingCreatedAt).isLocked) {
                    messagingService.showMessage('error', 'This certificate is locked (>24 hours since creation) and cannot be edited.');
                    return $q.reject();
                }
                $scope.saving = true;
                var payload = buildPayload();
                var jsonValue = JSON.stringify(payload);
                var savePromise;

                if ($scope.editingObsUuid) {
                    savePromise = $http.post('/openmrs/ws/rest/v1/obs/' + $scope.editingObsUuid, {
                        value: jsonValue
                    }, { withCredentials: true });
                } else {
                    var encPayload = {
                        patient: $scope.patient.uuid,
                        encounterType: 'Consultation',
                        encounterDatetime: new Date().toISOString(),
                        location: sessionService.getLoginLocationUuid(),
                        obs: [{
                            concept: CERT_CONCEPT_UUID,
                            value: jsonValue
                        }]
                    };
                    var vUuid = getActiveVisitUuid();
                    if (vUuid) {
                        encPayload.visit = vUuid;
                    }
                    savePromise = $http.post('/openmrs/ws/rest/v1/encounter', encPayload, { withCredentials: true });
                }

                return spinner.forPromise(savePromise.then(function (resp) {
                    $scope.saving = false;
                    $scope.isDirty = false;
                    if (resp && resp.data && resp.data.obs && resp.data.obs.length > 0) {
                        $scope.editingObsUuid = resp.data.obs[0].uuid;
                    } else if (resp && resp.data && resp.data.uuid) {
                        $scope.editingObsUuid = resp.data.uuid;
                    }
                    $scope.editingCreatedAt = payload.createdAt;
                    $scope.editingCreatedBy = payload.createdBy;
                    $scope.editingAuditLog = angular.copy(payload.auditLog || []);
                    messagingService.showMessage('info', 'Certificate saved to patient record.');
                    return $scope.loadSavedCertificates().then(function () {
                        if (andPrint) {
                            $scope.printCurrentCertificate(payload);
                        }
                    });
                }, function (err) {
                    $scope.saving = false;
                    messagingService.showMessage('error', 'Failed to save certificate: ' + ((err && err.data && err.data.error && err.data.error.message) || 'Server error'));
                }));
            };

            $scope.editSavedCertificate = function (item) {
                if (!item || !item.raw) return;
                if (item.isLocked || H.getLockInfo(item.createdAt).isLocked) {
                    messagingService.showMessage('error', 'This certificate is locked (>24 hours since creation) and cannot be edited.');
                    return;
                }
                var p = angular.copy(item.raw);
                $scope.editingObsUuid = item.obsUuid;
                $scope.editingCreatedAt = item.createdAt || p.createdAt || item.obsDatetime;
                $scope.editingCreatedBy = item.createdBy || p.createdBy || item.issuedBy;
                $scope.editingAuditLog = angular.copy(item.auditLog || p.auditLog || []);
                $scope.selectedType = p.type || 'sick_leave';
                var blank = createBlankCert($scope.selectedType);
                blank.certificateNumber = p.certificateNumber || blank.certificateNumber;
                blank.issueDateObj = isoToDateObj(p.issueDate) || new Date();
                blank.data = angular.extend({}, blank.data, p.data || {});
                blank.data.examinedDateObj = isoToDateObj(blank.data.examinedDate);
                blank.data.admittedFromObj = isoToDateObj(blank.data.admittedFrom);
                blank.data.admittedToObj = isoToDateObj(blank.data.admittedTo);
                blank.data.leaveFromObj = isoToDateObj(blank.data.leaveFrom);
                blank.data.leaveToObj = isoToDateObj(blank.data.leaveTo);
                blank.data.returnDateObj = isoToDateObj(blank.data.returnDate);
                blank.data.reevaluateDateObj = isoToDateObj(blank.data.reevaluateDate);
                blank.data.dateOfDeathObj = isoToDateObj(blank.data.dateOfDeath);
                blank.data.deathDobObj = isoToDateObj(blank.data.deathDob);
                blank.data.birthDateObj = isoToDateObj(blank.data.birthDate);
                if (!blank.data.causeB && blank.data.intermediateCause) {
                    blank.data.causeB = blank.data.intermediateCause;
                }
                if (!blank.data.causeBInterval && blank.data.intermediateInterval) {
                    blank.data.causeBInterval = blank.data.intermediateInterval;
                }
                $scope.cert = blank;
                $scope.isDirty = false;
                $window.scrollTo(0, 0);
            };

            $scope.deleteSavedCertificate = function (item) {
                if (!item || !item.obsUuid) return;
                if (item.isLocked || H.getLockInfo(item.createdAt).isLocked) {
                    messagingService.showMessage('error', 'This certificate is locked (>24 hours since creation) and cannot be deleted.');
                    return;
                }
                if (!$window.confirm('Void/delete certificate ' + (item.certificateNumber || '') + '?')) return;
                var actorName = getCurrentUserFullName();
                var nowIso = new Date().toISOString();
                var entries = angular.copy(item.auditLog || (item.raw && item.raw.auditLog) || []);
                if (entries.length === 0) {
                    entries.push({
                        action: 'Created',
                        by: item.createdBy || item.issuedBy || actorName,
                        at: item.createdAt || item.obsDatetime || nowIso,
                        certificateNumber: item.certificateNumber,
                        typeLabel: item.typeLabel,
                        details: item.summary || ''
                    });
                }
                entries.push({
                    action: 'Deleted',
                    by: actorName,
                    at: nowIso,
                    certificateNumber: item.certificateNumber,
                    typeLabel: item.typeLabel,
                    details: item.summary || ''
                });
                var auditPayload = {
                    version: 1,
                    isAuditRecord: true,
                    type: 'audit_archive',
                    certificateNumber: item.certificateNumber,
                    entries: entries
                };
                var auditJson = JSON.stringify(auditPayload);
                var auditPromise;
                if (item.encounterUuid) {
                    auditPromise = $http.post('/openmrs/ws/rest/v1/obs', {
                        person: $scope.patient.uuid,
                        concept: CERT_CONCEPT_UUID,
                        encounter: item.encounterUuid,
                        obsDatetime: nowIso,
                        value: auditJson
                    }, { withCredentials: true });
                } else {
                    var encPayload = {
                        patient: $scope.patient.uuid,
                        encounterType: 'Consultation',
                        encounterDatetime: nowIso,
                        location: sessionService.getLoginLocationUuid(),
                        obs: [{
                            concept: CERT_CONCEPT_UUID,
                            value: auditJson
                        }]
                    };
                    var vUuid = getActiveVisitUuid();
                    if (vUuid) {
                        encPayload.visit = vUuid;
                    }
                    auditPromise = $http.post('/openmrs/ws/rest/v1/encounter', encPayload, { withCredentials: true });
                }

                spinner.forPromise(auditPromise.then(function () {
                    return $http.delete('/openmrs/ws/rest/v1/obs/' + item.obsUuid, { withCredentials: true });
                }).then(function () {
                    if ($scope.editingObsUuid === item.obsUuid) {
                        $scope.newCertificate();
                    }
                    messagingService.showMessage('info', 'Certificate deleted and logged by ' + actorName + '.');
                    return $scope.loadSavedCertificates();
                }, function (err) {
                    messagingService.showMessage('error', 'Failed to delete certificate: ' + ((err && err.data && err.data.error && err.data.error.message) || 'Server error'));
                }));
            };

            $scope.printCurrentCertificate = function (payloadOverride) {
                var payload = payloadOverride || buildPayload();
                var printScope = $rootScope.$new();
                printScope.printCert = H.prepareForPrint(payload, $scope.hospitalInfo, $scope.patient, $filter);
                printer.printFromScope(appService.configBaseUrl() + '/customDisplayControl/views/certificatePrint.html?v=20261201i', printScope, function () {
                    printScope.$destroy();
                });
            };

            $scope.printSavedCertificate = function (item) {
                if (!item || !item.raw) return;
                $scope.printCurrentCertificate(item.raw);
            };

            // Also hook Consultation top-right Save button so unsaved changes on the Certificate tab persist
            var onPreSaveCertificate = function () {
                if ($scope.isDirty && !$scope.editingObsUuid && $scope.consultation && $scope.consultation.observations) {
                    var payload = buildPayload();
                    $scope.consultation.observations.push({
                        concept: { uuid: CERT_CONCEPT_UUID, name: 'Patient Certificate JSON' },
                        value: JSON.stringify(payload),
                        observationDateTime: new Date(),
                        voided: false
                    });
                    $scope.isDirty = false;
                }
            };

            if ($scope.consultation && $scope.consultation.preSaveHandler) {
                $scope.consultation.preSaveHandler.register('certificateSaveHandlerKey', onPreSaveCertificate);
            }
            $scope.$on('$destroy', function () {
                if ($scope.consultation && $scope.consultation.preSaveHandler) {
                    $scope.consultation.preSaveHandler.unregister && $scope.consultation.preSaveHandler.unregister('certificateSaveHandlerKey');
                }
            });

            loadHospitalHeader().then(function () {
                $scope.cert.data.facilityName = $scope.hospitalInfo.name;
            });
            $scope.prefillFromVisit(true);
            $scope.loadSavedCertificates();
        }
    ]);
