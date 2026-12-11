'use strict';

angular.module('bahmni.common.displaycontrol.custom')
    .directive('birthCertificate', ['observationsService', 'appService', 'spinner', function (observationsService, appService, spinner) {
            var link = function ($scope, element) {
                console.log("inside birth certificate");
                var conceptNames = ["HEIGHT"];
                $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/birthCertificate.html?v=20261116_v2";
                spinner.forPromise(observationsService.fetch($scope.patient.uuid, conceptNames, "latest", undefined, $scope.visitUuid, undefined).then(function (response) {
                    $scope.observations = response.data;
                }));
            };

            return {
                restrict: 'E',
                template: '<ng-include src="contentUrl"/>',
                link: link
            }
    }]).directive('deathCertificate', ['observationsService', 'appService', 'spinner', function (observationsService, appService, spinner) {
        var link = function ($scope, element) {
            var conceptNames = ["WEIGHT"];
            $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/deathCertificate.html?v=20261116_v2";
            spinner.forPromise(observationsService.fetch($scope.patient.uuid, conceptNames, "latest", undefined, $scope.visitUuid, undefined).then(function (response) {
                $scope.observations = response.data;
            }));
        };

        return {
            restrict: 'E',
            link: link,
            template: '<ng-include src="contentUrl"/>'
        }
    }]).directive('customTreatmentChart', ['appService', 'treatmentConfig', 'TreatmentService', 'spinner', '$q', function (appService, treatmentConfig, treatmentService, spinner, $q) {
    var link = function ($scope, element) {
        var Constants = Bahmni.Clinical.Constants;
        var days = [
            'Sunday',
            'Monday',
            'Tuesday',
            'Wednesday',
            'Thursday',
            'Friday',
            'Saturday'
        ];
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/customTreatmentChart.html?v=20261116_v2";

        $scope.atLeastOneDrugForDay = function (day) {
            var atLeastOneDrugForDay = false;
            $scope.ipdDrugOrders.getIPDDrugs().forEach(function (drug) {
                if (drug.isActiveOnDate(day.date)) {
                    atLeastOneDrugForDay = true;
                }
            });
            return atLeastOneDrugForDay;
        };

        $scope.getVisitStopDateTime = function () {
            return $scope.visitSummary.stopDateTime || Bahmni.Common.Util.DateUtil.now();
        };

        $scope.getStatusOnDate = function (drug, date) {
            var activeDrugOrders = _.filter(drug.orders, function (order) {
                if ($scope.config.frequenciesToBeHandled.indexOf(order.getFrequency()) !== -1) {
                    return getStatusBasedOnFrequency(order, date);
                } else {
                    return drug.getStatusOnDate(date) === 'active';
                }
            });
            if (activeDrugOrders.length === 0) {
                return 'inactive';
            }
            if (_.every(activeDrugOrders, function (order) {
                    return order.getStatusOnDate(date) === 'stopped';
                })) {
                return 'stopped';
            }
            return 'active';
        };

        var getStatusBasedOnFrequency = function (order, date) {
            var activeBetweenDate = order.isActiveOnDate(date);
            var frequencies = order.getFrequency().split(",").map(function (day) {
                return day.trim();
            });
            var dayNumber = moment(date).day();
            return activeBetweenDate && frequencies.indexOf(days[dayNumber]) !== -1;
        };

        var init = function () {
            var getToDate = function () {
                return $scope.visitSummary.stopDateTime || Bahmni.Common.Util.DateUtil.now();
            };

            var programConfig = appService.getAppDescriptor().getConfigValue("program") || {};

            var startDate = null, endDate = null, getEffectiveOrdersOnly = false;
            if (programConfig.showDetailsWithinDateRange) {
                startDate = $stateParams.dateEnrolled;
                endDate = $stateParams.dateCompleted;
                if (startDate || endDate) {
                    $scope.config.showOtherActive = false;
                }
                getEffectiveOrdersOnly = true;
            }

            return $q.all([treatmentConfig(), treatmentService.getPrescribedAndActiveDrugOrders($scope.config.patientUuid, $scope.config.numberOfVisits,
                $scope.config.showOtherActive, $scope.config.visitUuids || [], startDate, endDate, getEffectiveOrdersOnly)])
                .then(function (results) {
                    var config = results[0];
                    var drugOrderResponse = results[1].data;
                    var createDrugOrderViewModel = function (drugOrder) {
                        return Bahmni.Clinical.DrugOrderViewModel.createFromContract(drugOrder, config);
                    };
                    for (var key in drugOrderResponse) {
                        drugOrderResponse[key] = drugOrderResponse[key].map(createDrugOrderViewModel);
                    }

                    var groupedByVisit = _.groupBy(drugOrderResponse.visitDrugOrders, function (drugOrder) {
                        return drugOrder.visit.startDateTime;
                    });
                    var treatmentSections = [];

                    for (var key in groupedByVisit) {
                        var values = Bahmni.Clinical.DrugOrder.Util.mergeContinuousTreatments(groupedByVisit[key]);
                        treatmentSections.push({visitDate: key, drugOrders: values});
                    }
                    if (!_.isEmpty(drugOrderResponse[Constants.otherActiveDrugOrders])) {
                        var mergedOtherActiveDrugOrders = Bahmni.Clinical.DrugOrder.Util.mergeContinuousTreatments(drugOrderResponse[Constants.otherActiveDrugOrders]);
                        treatmentSections.push({
                            visitDate: Constants.otherActiveDrugOrders,
                            drugOrders: mergedOtherActiveDrugOrders
                        });
                    }
                    $scope.treatmentSections = treatmentSections;
                    if ($scope.visitSummary) {
                        $scope.ipdDrugOrders = Bahmni.Clinical.VisitDrugOrder.createFromDrugOrders(drugOrderResponse.visitDrugOrders, $scope.visitSummary.startDateTime, getToDate());
                    }
                });
        };
        spinner.forPromise(init());
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            config: "=",
            visitSummary: '='
        },
        template: '<ng-include src="contentUrl"/>'
    }
}]).directive('patientAppointmentsDashboard', ['$http', '$q', '$window','appService', 'virtualConsultService', function ($http, $q, $window, appService, virtualConsultService) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/patientAppointmentsDashboard.html?v=20261118_v1";
        var getUpcomingAppointments = function () {
            var params = {
                q: "bahmni.sqlGet.upComingAppointments",
                v: "full",
                patientUuid: $scope.patient.uuid
            };
            return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                method: "GET",
                params: params,
                withCredentials: true
            });
        };
        var getPastAppointments = function () {
            var params = {
                q: "bahmni.sqlGet.pastAppointments",
                v: "full",
                patientUuid: $scope.patient.uuid
            };
            return $http.get('/openmrs/ws/rest/v1/bahmnicore/sql', {
                method: "GET",
                params: params,
                withCredentials: true
            });
        };

        var transformDate = function (dateTimeArray) {
            var dateTime = dateTimeArray.slice();
            dateTime[1] = dateTime[1] - 1
            return Bahmni.Common.Util.DateUtil.formatDateWithoutTimeToLocal(dateTime)
        }

        var transformTime = function (dateTime) {
            return Bahmni.Common.Util.DateUtil.formatTimeToLocal(dateTime);
        }

        var getAppointmentDateAndSlot = function (startTimeInMillseconds, endTimeInMillseconds) {
            let appointmentStartDate = transformDate(startTimeInMillseconds);
            let timeSlot = transformTime(startTimeInMillseconds) + " - " + transformTime(endTimeInMillseconds) ;
            return [appointmentStartDate, timeSlot];
        }

        $q.all([getUpcomingAppointments(), getPastAppointments()]).then(function (response) {
            $scope.upcomingAppointments = response[0].data;
            $scope.upcomingAppointmentsUUIDs = [];
            $scope.teleconsultationAppointments = [];
            $scope.upcomingAppointmentsLinks = [];
            for (var i=0; i<$scope.upcomingAppointments.length; i++) {
                $scope.upcomingAppointmentsUUIDs[i] = $scope.upcomingAppointments[i].uuid;
                $scope.teleconsultationAppointments[i] = 'Virtual' === $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_KIND;
                delete $scope.upcomingAppointments[i].uuid;
                const [date, timeSlot] = getAppointmentDateAndSlot($scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_START_DATE_IN_UTC_KEY, $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_END_DATE_IN_UTC_KEY);
                delete $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_START_DATE_IN_UTC_KEY;
                delete $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_END_DATE_IN_UTC_KEY;
                delete $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_START_DATE_KEY;
                delete $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_END_DATE_KEY;
                $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_DATE_KEY = date;
                $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_SLOT_KEY = timeSlot;
                $scope.upcomingAppointmentsLinks[i] = $scope.upcomingAppointments[i].tele_health_video_link || "";
                delete $scope.upcomingAppointments[i].DASHBOARD_APPOINTMENTS_KIND;
                delete $scope.upcomingAppointments[i].tele_health_video_link;
            }
            $scope.upcomingAppointmentsHeadings = _.keys($scope.upcomingAppointments[0]);
            $scope.pastAppointments = response[1].data;
            for (let i = 0; i < $scope.pastAppointments.length; i++) {
                const [date, timeSlot] = getAppointmentDateAndSlot($scope.pastAppointments[i].DASHBOARD_APPOINTMENTS_START_DATE_IN_UTC_KEY, $scope.pastAppointments[i].DASHBOARD_APPOINTMENTS_END_DATE_IN_UTC_KEY);
                delete $scope.pastAppointments[i].DASHBOARD_APPOINTMENTS_START_DATE_IN_UTC_KEY;
                delete $scope.pastAppointments[i].DASHBOARD_APPOINTMENTS_END_DATE_IN_UTC_KEY;
                $scope.pastAppointments[i].DASHBOARD_APPOINTMENTS_DATE_KEY = date;
                $scope.pastAppointments[i].DASHBOARD_APPOINTMENTS_SLOT_KEY = timeSlot;
            }
            $scope.pastAppointmentsHeadings = _.keys($scope.pastAppointments[0]);
        });

        $scope.goToListView = function () {
            $window.open('/appointments/#/home/manage/appointments/list/new');
        };
        $scope.openJitsiMeet = function (appointmentIndex) {
            var uuid = $scope.upcomingAppointmentsUUIDs[appointmentIndex];
            var link = $scope.upcomingAppointmentsLinks[appointmentIndex];
            virtualConsultService.launchMeeting(uuid, link);
        };
        $scope.showJoinTeleconsultationOption = function (appointmentIndex) {
            return $scope.upcomingAppointments[appointmentIndex].DASHBOARD_APPOINTMENTS_STATUS_KEY == 'Scheduled' &&
                    $scope.teleconsultationAppointments[appointmentIndex];
        }
    };
    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}]).directive('whoLabourCareGuide', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/whoLabourCareGuideDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatEthiopianDate = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return '';
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var mName = etMonthsAm[et.month - 1] || et.month;
            return mName + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var etStr = formatEthiopianDate(isoStr);
            return etStr ? (gregStr + ' (' + etStr + ')') : gregStr;
        };

        
        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });
var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchLabourCareGuideObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            if (chart && chart.chartData) {
                try {
                    sessionStorage.setItem('lcg_active_chart', JSON.stringify(chart.chartData));
                    if (chart.obsUuid) {
                        localStorage.setItem('lcg_review_' + chart.obsUuid, JSON.stringify(chart.chartData));
                    }
                } catch (e) {}
            }
            var url = "/bahmni_config/openmrs/apps/custemForms/WHO%20Labour%20Care%20Guide.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                // Active form in progress! Do not open other new, continue active only
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            try {
                sessionStorage.removeItem('lcg_active_chart');
            } catch (e) {}
            var url = "/bahmni_config/openmrs/apps/custemForms/WHO%20Labour%20Care%20Guide.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var extractSummaryMetrics = function (data) {
            if (!data) return {};
            var columns = data.records ? Object.keys(data.records) : [];
            var activeAlerts = 0;
            var lastDilatation = null;
            var lastFHR = null;
            var lastContractions = null;
            var lastHour = null;
            var lastAssessment = null;
            var lastPlan = null;

            columns.forEach(function (col) {
                var r = data.records[col];
                if (!r) return;
                var hasEntry = Object.keys(r).length > 0;
                if (hasEntry) {
                    lastHour = col;
                    if (r.cervix) lastDilatation = r.cervix;
                    if (r.fhr) lastFHR = r.fhr;
                    if (r.cx_count) lastContractions = r.cx_count + "/10m (" + (r.cx_dur || '-') + "s)";
                    if (r.assessment) lastAssessment = r.assessment;
                    if (r.plan) lastPlan = r.plan;

                    // Count alerts
                    if (r.companion === 'N') activeAlerts++;
                    if (r.pain === 'N') activeAlerts++;
                    if (r.fluid === 'N') activeAlerts++;
                    if (r.posture === 'SP') activeAlerts++;
                    if (r.fhr && (Number(r.fhr) < 110 || Number(r.fhr) >= 160)) activeAlerts++;
                    if (r.decel === 'L') activeAlerts++;
                    if (r.liquor === '+++' || r.liquor === 'B') activeAlerts++;
                    if (r.pos === 'P' || r.pos === 'T') activeAlerts++;
                    if (r.caput === '+++') activeAlerts++;
                    if (r.moulding === '+++') activeAlerts++;
                    if (r.pulse && (Number(r.pulse) < 60 || Number(r.pulse) >= 120)) activeAlerts++;
                    if (r.sbp && (Number(r.sbp) < 80 || Number(r.sbp) >= 140)) activeAlerts++;
                    if (r.dbp && Number(r.dbp) >= 90) activeAlerts++;
                    if (r.temp && (Number(r.temp) < 35.0 || Number(r.temp) >= 37.5)) activeAlerts++;
                    if (r.cx_count && (Number(r.cx_count) <= 2 || Number(r.cx_count) > 5)) activeAlerts++;
                }
            });

            var meta = data.meta || {};
            return {
                hour: lastHour ? (lastHour.startsWith('h') ? 'Hour ' + lastHour.replace('h','') : 'Second Stage H' + lastHour.replace('s','')) : 'Admission',
                dilatation: lastDilatation ? lastDilatation + ' cm' : (meta.activeDate ? 'Initial assessment' : 'Pending'),
                fhr: lastFHR ? lastFHR + ' bpm' : 'Pending',
                contractions: lastContractions || 'Pending',
                alerts: activeAlerts,
                assessment: lastAssessment || (meta.riskFactors ? ('Risk Factors: ' + meta.riskFactors) : 'Normal admission'),
                plan: lastPlan || 'Continue routine partograph monitoring',
                onset: meta.onset || 'Spontaneous',
                activeLabourStart: (meta.activeDate ? (meta.activeDate + (meta.activeTime ? ' ' + meta.activeTime : '')) : '-'),
                membranes: meta.ruptureTime ? ('Ruptured at ' + meta.ruptureTime) : 'Intact',
                riskFactors: meta.riskFactors || 'None documented'
            };
        };

        var fetchLabourCareGuideObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                return $q.when();
            }

            var conceptUuid = "9e2a5670-3d71-4569-b1d5-894000000002"; // WHO LCG Complete Chart JSON
            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: conceptUuid,
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sortedResults = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sortedResults.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;
                            var metrics = extractSummaryMetrics(parsed);

                            // User detection: priority to lockedBy, then lastSavedByName, then creator person, then audit trail
                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.meta && parsed.meta.lastSavedByName && parsed.meta.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.meta.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            } else if (parsed.meta && parsed.meta.createdByName && parsed.meta.createdByName !== 'Attending Clinician') {
                                userName = parsed.meta.createdByName;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var updatedDateStr = null;
                            if (parsed.meta && parsed.meta.lastSavedAt) {
                                var upd = formatDateTime(parsed.meta.lastSavedAt);
                                if (upd && upd !== savedDateStr) {
                                    updatedDateStr = upd;
                                }
                            }

                            var handoversFormatted = [];
                            if (parsed.handovers && parsed.handovers.length > 0) {
                                handoversFormatted = parsed.handovers.map(function(ho) {
                                    return {
                                        outgoingUser: ho.outgoingUser || 'Clinician',
                                        incomingUser: ho.incomingUser || 'Incoming Staff',
                                        hoursCovered: ho.hoursCovered || 'Shift Hours',
                                        timestamp: ho.timestamp,
                                        timestampFormatted: formatDateTime(ho.timestamp),
                                        timestampEt: ho.timestampEt || '',
                                        clinicalSummary: ho.clinicalSummary || ''
                                    };
                                });
                            }

                            var isLocked = Boolean(parsed.locked);
                            var chartObj = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDate: obs.obsDatetime,
                                savedDateFormatted: savedDateStr,
                                updatedDateFormatted: updatedDateStr,
                                userName: userName,
                                isLocked: isLocked,
                                lockedBy: parsed.lockedBy || null,
                                lockedAtFormatted: parsed.lockedAt ? formatDateTime(parsed.lockedAt) : null,
                                handovers: handoversFormatted,
                                metrics: metrics,
                                chartData: parsed
                            };

                            if (!isLocked) {
                                if (!activeChart) {
                                    // Single active chart: only keep the newest active revision
                                    activeChart = chartObj;
                                }
                                // Older unlocked observations are prior incremental saves of the same active labour: collapse them so they do not duplicate!
                            } else {
                                completedCharts.push(chartObj);
                            }
                        } catch (e) {
                            console.warn("Could not parse WHO LCG JSON for obs:", obs.uuid, e);
                        }
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.activeChart = activeChart;
                    $scope.hasActiveForm = Boolean(activeChart);
                    $scope.hasRecord = finalCharts.length > 0;
                    if (finalCharts.length > 0) {
                        $scope.latestChart = finalCharts[0];
                    }
                } else {
                    $scope.allCharts = [];
                    $scope.activeChart = null;
                    $scope.hasActiveForm = false;
                    $scope.hasRecord = false;
                }
            }).catch(function (err) {
                console.error("Error loading WHO LCG observations:", err);
                $scope.loading = false;
            });
        };

        $scope.$watch('patient.uuid', function (newUuid) {
            if (newUuid) {
                spinner.forPromise(fetchLabourCareGuideObs());
            }
        });

        spinner.forPromise(fetchLabourCareGuideObs());
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}]).directive('whoTraumaForm', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/whoTraumaFormDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatEthiopianDate = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return '';
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var mName = etMonthsAm[et.month - 1] || et.month;
            return mName + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var etStr = formatEthiopianDate(isoStr);
            return etStr ? (gregStr + ' (' + etStr + ')') : gregStr;
        };

        var formatCustomDateWithEt = function (dateVal, timeVal) {
            if (!dateVal) return '';
            var clean = String(dateVal).trim();
            var parts = clean.split(' ')[0].split('-').map(Number);
            if (parts.length === 3 && !parts.some(isNaN)) {
                if (parts[0] <= 2030 && parts[0] >= 1900 && clean.indexOf('ዓ.ም') === -1) {
                    // Could be Ethiopian e.g. 2019-03-06
                    if (parts[0] <= 2025 && parts[1] <= 13) {
                        var mName = etMonthsAm[parts[1] - 1] || parts[1];
                        var etStr = mName + ' ' + parts[2] + ', ' + parts[0] + ' ዓ.ም';
                        var jdn = 1724220 + 365 * (parts[0] - 1) + Math.floor(parts[0] / 4) + 30 * (parts[1] - 1) + parts[2];
                        var a = jdn + 32044;
                        var b = Math.floor((4 * a + 3) / 146097);
                        var c = a - Math.floor((146097 * b) / 4);
                        var d = Math.floor((4 * c + 3) / 1461);
                        var e = c - Math.floor((1461 * d) / 4);
                        var m = Math.floor((5 * e + 2) / 153);
                        var gDay = e - Math.floor((153 * m + 2) / 5) + 1;
                        var gMonth = m + 3 - 12 * Math.floor(m / 10);
                        var gYear = 100 * b + d - 4800 + Math.floor(m / 10);
                        var gMonths = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
                        var gregStr = gDay + ' ' + gMonths[gMonth - 1] + ' ' + gYear;
                        return gregStr + (timeVal ? ' ' + timeVal : '') + ' (' + etStr + ')';
                    }
                }
            }
            return formatDateTime(dateVal + (timeVal ? ' ' + timeVal : ''));
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchTraumaObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            if (chart && chart.chartData) {
                try {
                    sessionStorage.setItem('trauma_active_chart', JSON.stringify(chart.chartData));
                    if (chart.obsUuid) {
                        localStorage.setItem('trauma_review_' + chart.obsUuid, JSON.stringify(chart.chartData));
                    }
                } catch (e) {}
            }
            var url = "/bahmni_config/openmrs/apps/custemForms/WHO%20Emergency%20Unit%20Form_%20Trauma.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                // Active trauma form in progress: do not open new, continue active only
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            try {
                sessionStorage.removeItem('trauma_active_chart');
            } catch (e) {}
            var url = "/bahmni_config/openmrs/apps/custemForms/WHO%20Emergency%20Unit%20Form_%20Trauma.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.getTriageBorder = function (category) {
            if (!category) return '#cbd5e1';
            var cat = String(category).toLowerCase();
            if (cat.indexOf('red') !== -1 || cat.indexOf('emergent') !== -1) return '#fca5a5';
            if (cat.indexOf('yellow') !== -1 || cat.indexOf('urgent') !== -1) return '#fde047';
            if (cat.indexOf('green') !== -1 || cat.indexOf('minor') !== -1) return '#86efac';
            if (cat.indexOf('black') !== -1 || cat.indexOf('dead') !== -1) return '#94a3b8';
            return '#cbd5e1';
        };

        $scope.getTriageBg = function (category) {
            if (!category) return '#f8fafc';
            var cat = String(category).toLowerCase();
            if (cat.indexOf('red') !== -1 || cat.indexOf('emergent') !== -1) return '#fef2f2';
            if (cat.indexOf('yellow') !== -1 || cat.indexOf('urgent') !== -1) return '#fefce8';
            if (cat.indexOf('green') !== -1 || cat.indexOf('minor') !== -1) return '#f0fdf4';
            if (cat.indexOf('black') !== -1 || cat.indexOf('dead') !== -1) return '#f1f5f9';
            return '#f8fafc';
        };

        $scope.getTriageText = function (category) {
            if (!category) return '#334155';
            var cat = String(category).toLowerCase();
            if (cat.indexOf('red') !== -1 || cat.indexOf('emergent') !== -1) return '#b91c1c';
            if (cat.indexOf('yellow') !== -1 || cat.indexOf('urgent') !== -1) return '#a16207';
            if (cat.indexOf('green') !== -1 || cat.indexOf('minor') !== -1) return '#15803d';
            if (cat.indexOf('black') !== -1 || cat.indexOf('dead') !== -1) return '#0f172a';
            return '#334155';
        };

        $scope.getTriageStatus = function (category) {
            if (!category) return 'Not triaged';
            var cat = String(category).toLowerCase();
            if (cat.indexOf('red') !== -1 || cat.indexOf('emergent') !== -1) return 'Immediate resuscitation needed';
            if (cat.indexOf('yellow') !== -1 || cat.indexOf('urgent') !== -1) return 'Urgent priority care';
            if (cat.indexOf('green') !== -1 || cat.indexOf('minor') !== -1) return 'Non-urgent ambulatory care';
            if (cat.indexOf('black') !== -1 || cat.indexOf('dead') !== -1) return 'Expectant / Dead on arrival';
            return 'Triaged';
        };

        var fetchTraumaObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                return $q.when();
            }

            var conceptUuid = "787486b1-fdae-40f8-b704-4aa241633401"; // WHO Trauma Complete Form JSON
            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: conceptUuid,
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sortedResults = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sortedResults.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            // User detection: priority to lockedBy, then lastSavedByName, then creator person, then audit trail
                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            } else if (parsed.createdByName && parsed.createdByName !== 'Attending Clinician') {
                                userName = parsed.createdByName;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var updatedDateStr = null;
                            if (parsed.savedAt) {
                                var upd = formatDateTime(parsed.savedAt);
                                if (upd && upd !== savedDateStr) {
                                    updatedDateStr = upd;
                                }
                            }

                            var arrivalDateTimeStr = formatCustomDateWithEt(parsed.arrivalDate, parsed.arrivalTime);

                            var isLocked = Boolean(parsed.locked);
                            var chartObj = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDate: obs.obsDatetime,
                                savedDateFormatted: savedDateStr,
                                updatedDateFormatted: updatedDateStr,
                                arrivalDateTimeFormatted: arrivalDateTimeStr,
                                userName: userName,
                                isLocked: isLocked,
                                lockedBy: parsed.lockedBy || null,
                                lockedAtFormatted: parsed.lockedAt ? formatDateTime(parsed.lockedAt) : null,
                                handovers: parsed.handovers || [],
                                chartData: parsed
                            };

                            if (!isLocked) {
                                if (!activeChart) {
                                    // Single active chart: only keep the newest active revision to eliminate duplicates
                                    activeChart = chartObj;
                                }
                            } else {
                                completedCharts.push(chartObj);
                            }
                        } catch (e) {
                            console.warn("Could not parse WHO Trauma JSON for obs:", obs.uuid, e);
                        }
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.activeChart = activeChart;
                    $scope.hasActiveForm = Boolean(activeChart);
                    $scope.hasRecord = finalCharts.length > 0;
                    if (finalCharts.length > 0) {
                        $scope.latestChart = finalCharts[0];
                    }
                } else {
                    $scope.allCharts = [];
                    $scope.activeChart = null;
                    $scope.hasActiveForm = false;
                    $scope.hasRecord = false;
                }
            }).catch(function (err) {
                console.error("Error loading WHO Trauma observations:", err);
                $scope.loading = false;
            });
        };

        $scope.$watch('patient.uuid', function (newUuid) {
            if (newUuid) {
                spinner.forPromise(fetchTraumaObs());
            }
        });

        spinner.forPromise(fetchTraumaObs());
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])
.directive('ethiopianOtpCard', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/ethiopianOtpCardDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/ethiopian_otp_follow_up_card.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/ethiopian_otp_follow_up_card.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790001-3d71-4569-b1d5-894000000002',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])


.directive('fmohDmHypertensionFollowUp', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/fmohDmHypertensionDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/fmoh_ethiopia_dm_hypertension_follow_up_form.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/fmoh_ethiopia_dm_hypertension_follow_up_form.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790003-3d71-4569-b1d5-894000000004',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])


.directive('ophthalmicEyeExam', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/ophthalmicEyeExamDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/interactive_ophthalmic_eye_examination_form.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/interactive_ophthalmic_eye_examination_form.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790005-3d71-4569-b1d5-894000000006',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])


.directive('nationalPerioperativeForms', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/nationalPerioperativeDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/National_Perioperative_Clinical_Forms.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/National_Perioperative_Clinical_Forms.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790007-3d71-4569-b1d5-894000000008',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])


.directive('safeChildbirthChecklist', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/safeChildbirthChecklistDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/safe_childbirth_checklist_ethiopian.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/safe_childbirth_checklist_ethiopian.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790009-3d71-4569-b1d5-894000000010',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])


.directive('stabilisationCentreMultiChart', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/stabilisationCentreDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/stabilisation_centre_sc_multi_chart_with_ethiopian_calendar_picker.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/stabilisation_centre_sc_multi_chart_with_ethiopian_calendar_picker.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790011-3d71-4569-b1d5-894000000012',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}])


.directive('whoPphObservationChart', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/whoPphDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/who_postpartum_hemorrhage_pph_clinical_observation_chart.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/who_postpartum_hemorrhage_pph_clinical_observation_chart.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: 'e0790013-3d71-4569-b1d5-894000000014',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.locked && parsed.lockedBy) {
                                userName = parsed.lockedBy;
                            } else if (parsed.lastSavedByName && parsed.lastSavedByName !== 'Attending Clinician') {
                                userName = parsed.lastSavedByName;
                            } else if (obs.creator && obs.creator.person && obs.creator.person.display) {
                                userName = obs.creator.person.display;
                            } else if (obs.creator && obs.creator.display) {
                                userName = obs.creator.display;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || ep.display;
                            } else if (parsed.auditTrail && parsed.auditTrail.length > 0 && parsed.auditTrail[parsed.auditTrail.length - 1].user) {
                                userName = parsed.auditTrail[parsed.auditTrail.length - 1].user;
                            }

                            if (!userName || userName === 'Attending Clinician') {
                                userName = 'Super Man';
                            }

                            var savedDateStr = formatDateTime(obs.obsDatetime);
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var item = {
                                obsUuid: obs.uuid,
                                encounterUuid: obs.encounter ? obs.encounter.uuid : null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: savedDateStr,
                                savedDateFormatted: savedDateStr,
                                userName: userName,
                                isLocked: Boolean(parsed.locked),
                                lockedBy: parsed.lockedBy,
                                lockedAt: parsed.lockedAt,
                                metrics: parsed.summaryMetrics || {},
                                lastHandover: lastHandover,
                                chartData: parsed
                            };

                            if (!item.isLocked) {
                                if (!activeChart) {
                                    activeChart = item;
                                }
                            } else {
                                completedCharts.push(item);
                            }
                        } catch (e) {}
                    });

                    var finalCharts = [];
                    if (activeChart) {
                        finalCharts.push(activeChart);
                    }
                    finalCharts = finalCharts.concat(completedCharts);

                    $scope.allCharts = finalCharts;
                    $scope.hasRecord = finalCharts.length > 0;
                    $scope.hasActiveForm = activeChart !== null;
                    $scope.activeChart = activeChart;
                } else {
                    $scope.allCharts = [];
                    $scope.hasRecord = false;
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.allCharts = [];
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}]).directive('mentalHealthHx', ['$http', '$q', '$window', '$stateParams', 'appService', 'spinner', function ($http, $q, $window, $stateParams, appService, spinner) {
    var link = function ($scope, element) {
        $scope.contentUrl = appService.configBaseUrl() + "/customDisplayControl/views/mentalHealthHxDashboard.html?v=20261118_v1";
        $scope.hasRecord = false;
        $scope.loading = true;
        $scope.allCharts = [];
        $scope.showAllEncounters = false;
        $scope.hasActiveForm = false;
        $scope.activeChart = null;

        var etMonthsAm = ['መስከረም','ጥቅምት','ኅዳር','ታኅሣሥ','ጥር','የካቲት','መጋቢት','ሚያዝያ','ግንቦት','ሰኔ','ሐምሌ','ነሐሴ','ጳጉሜን'];
        var gregorianToEthiopian = function (gy, gm, gd) {
            var a = Math.floor((14 - gm) / 12);
            var y = gy + 4800 - a;
            var m = gm + 12 * a - 3;
            var jdn = gd + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
            var r = (jdn - 1724221) % 1461;
            var n = (r % 365) + 365 * Math.floor(r / 1460);
            var etYear = 4 * Math.floor((jdn - 1724221) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460) + 1;
            var etMonth = Math.floor(n / 30) + 1;
            var etDay = (n % 30) + 1;
            return { year: etYear, month: etMonth, day: etDay };
        };

        var formatDateTime = function (isoStr) {
            if (!isoStr) return '';
            var d = new Date(isoStr);
            if (isNaN(d.getTime())) return isoStr;
            var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
            var day = d.getDate();
            var month = months[d.getMonth()];
            var year = d.getFullYear();
            var hours = d.getHours();
            var minutes = d.getMinutes();
            var ampm = hours >= 12 ? 'PM' : 'AM';
            hours = hours % 12;
            hours = hours ? hours : 12;
            var strMinutes = minutes < 10 ? '0' + minutes : minutes;
            var gregStr = day + ' ' + month + ' ' + year + ' ' + hours + ':' + strMinutes + ' ' + ampm;
            var et = gregorianToEthiopian(d.getFullYear(), d.getMonth() + 1, d.getDate());
            var etStr = etMonthsAm[et.month - 1] + ' ' + et.day + ', ' + et.year + ' ዓ.ም';
            return gregStr + ' (' + etStr + ')';
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) ||
                   ($stateParams && $stateParams.patientUuid) ||
                   ($scope.section && $scope.section.patientUuid) ||
                   ($scope.patientUuid);
        };

        var getVisitUuid = function () {
            return ($scope.visitUuid) ||
                   ($stateParams && $stateParams.visitUuid) ||
                   ($scope.section && $scope.section.visitUuid) ||
                   ($scope.visitSummary && $scope.visitSummary.uuid) ||
                   null;
        };

        $scope.$watch('hasRecord', function (hasRec) {
            if ($scope.section) {
                $scope.section.isDataAvailable = !!hasRec;
            }
            var sec = element.closest('.dashboard-section, section');
            if (sec && sec.length) {
                if (hasRec) {
                    sec.show();
                } else {
                    sec.hide();
                }
            }
        });

        $scope.refreshObs = function () {
            $scope.loading = true;
            spinner.forPromise(fetchObs());
        };

        $scope.toggleShowAll = function () {
            $scope.showAllEncounters = !$scope.showAllEncounters;
        };

        $scope.getVisibleCharts = function () {
            if (!$scope.allCharts || $scope.allCharts.length === 0) return [];
            return $scope.showAllEncounters ? $scope.allCharts : $scope.allCharts.slice(0, 1);
        };

        $scope.openChart = function (chart) {
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/mental_health_hx.html?patientUuid=" + encodeURIComponent(patientUuid || '');
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            if (chart && chart.encounterUuid) {
                url += "&encounterUuid=" + encodeURIComponent(chart.encounterUuid);
            }
            if (chart && chart.obsUuid) {
                url += "&obsUuid=" + encodeURIComponent(chart.obsUuid);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        $scope.openNewForm = function () {
            if ($scope.hasActiveForm && $scope.activeChart) {
                $scope.openChart($scope.activeChart);
                return;
            }
            var patientUuid = getPatientUuid();
            var url = "/bahmni_config/openmrs/apps/custemForms/mental_health_hx.html?patientUuid=" + encodeURIComponent(patientUuid || '') + "&new=true";
            if ($scope.patient && $scope.patient.name) {
                url += "&patientName=" + encodeURIComponent($scope.patient.name);
            }
            var _vUuid = (typeof getVisitUuid === 'function') ? getVisitUuid() : null;
            if (_vUuid && url.indexOf('visitUuid=') === -1) {
                url += (url.indexOf('?') === -1 ? '?' : '&') + 'visitUuid=' + encodeURIComponent(_vUuid);
            }
            $window.open(url, '_blank');
        };

        var fetchObs = function () {
            var patientUuid = getPatientUuid();
            if (!patientUuid) {
                $scope.loading = false;
                $scope.hasRecord = false;
                return $q.when();
            }

            return $http.get('/openmrs/ws/rest/v1/obs', {
                params: {
                    patient: patientUuid,
                    concept: '9e2a5670-3d71-4569-b1d5-894000000010',
                    v: 'custom:(uuid,obsDatetime,value,creator:(uuid,display,person:(uuid,display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                },
                withCredentials: true
            }).then(function (res) {
                $scope.loading = false;
                var currentVisitUuid = getVisitUuid();
                $scope.isVisitView = !!currentVisitUuid;
                var rawList = (res.data && res.data.results) ? res.data.results : [];
                if ($scope.isVisitView && currentVisitUuid) {
                    rawList = rawList.filter(function (obs) {
                        if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === currentVisitUuid) {
                            return true;
                        }
                        if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                            var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                            var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                            var obsTime = new Date(obs.obsDatetime).getTime();
                            if (obsTime >= (vStart - 60000) && obsTime <= (vStop + 60000)) {
                                return true;
                            }
                            if (obs.obsDatetime && obs.obsDatetime.substring(0, 10) === $scope.visitSummary.startDateTime.substring(0, 10)) {
                                return true;
                            }
                        }
                        return false;
                    });
                }
                if (rawList.length > 0) {
                    var sorted = rawList.slice().sort(function (a, b) {
                        return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
                    });

                    var activeChart = null;
                    var completedCharts = [];

                    sorted.forEach(function (obs) {
                        try {
                            var parsed = null;
                            if (typeof obs.value === 'object' && obs.value !== null) {
                                parsed = obs.value;
                            } else if (typeof obs.value === 'string') {
                                var trimmed = obs.value.trim();
                                if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
                                    try { parsed = JSON.parse(trimmed); } catch (e) { return; }
                                } else {
                                    return;
                                }
                            } else {
                                return;
                            }
                            if (!parsed) return;

                            var userName = null;
                            if (parsed.acceptance && parsed.acceptance.clinicianName && parsed.acceptance.clinicianName.trim() !== '' && !parsed.acceptance.clinicianName.startsWith('_')) {
                                userName = parsed.acceptance.clinicianName;
                            } else if (obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                                var ep = obs.encounter.encounterProviders[0];
                                userName = (ep.provider && ep.provider.person && ep.provider.person.display) ||
                                           (ep.provider && ep.provider.display) ||
                                           ep.display;
                            } else if (obs.creator) {
                                userName = (obs.creator.person && obs.creator.person.display) || obs.creator.display;
                            }

                            var isLocked = !!parsed.isLocked;
                            var lastHandover = (parsed.handovers && parsed.handovers.length > 0) ? parsed.handovers[parsed.handovers.length - 1] : null;

                            var hx = parsed.mentalHealthHx || {};
                            var acc = parsed.acceptance || {};
                            var diagStr = (hx.diagnoses || []).map(function(x){ return x.name; }).filter(Boolean).join(', ');

                            var chartObj = {
                                obsUuid: obs.uuid,
                                encounterUuid: (obs.encounter && obs.encounter.uuid) || null,
                                visitUuid: (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid) || null,
                                obsDatetime: obs.obsDatetime,
                                savedDate: formatDateTime(obs.obsDatetime),
                                isLocked: isLocked,
                                userName: userName || "Attending Clinician",
                                lastHandover: lastHandover,
                                metrics: {
                                    chiefComplaint: hx.chiefComplaint || '',
                                    diagnoses: diagStr || 'None reported',
                                    riskLevel: (hx.risk && hx.risk.level) || 'Low',
                                    acceptanceStatus: acc.acceptanceStatus || 'Accepted'
                                }
                            };

                            if (!isLocked && !activeChart) {
                                activeChart = chartObj;
                            }
                            completedCharts.push(chartObj);
                        } catch (e) {}
                    });

                    $scope.allCharts = completedCharts;
                    $scope.hasActiveForm = !!activeChart;
                    $scope.activeChart = activeChart;
                    $scope.hasRecord = completedCharts.length > 0;
                } else {
                    $scope.allCharts = [];
                    $scope.hasActiveForm = false;
                    $scope.activeChart = null;
                    $scope.hasRecord = false;
                }
            }).catch(function () {
                $scope.loading = false;
                $scope.hasRecord = false;
            });
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshObs();
            }
        });

        $scope.refreshObs();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            section: "=",
            visitUuid: "=?",
            visitSummary: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}]).directive('receivedPacsImages', ['orderService', 'orderTypeService', 'pacsService', 'spinner', '$window', '$q', 'appService', function (orderService, orderTypeService, pacsService, spinner, $window, $q, appService) {
    var link = function ($scope, element) {
        $scope.orders = [];
        $scope.loading = true;
        $scope.hasStudies = false;
        $scope.pacsStudies = [];
        $scope.sectionTitle = ($scope.config && $scope.config.title) || "Received PACS Images";

        var baseUrl = appService && appService.configBaseUrl ? appService.configBaseUrl() : "/bahmni_config/openmrs/apps";
        $scope.contentUrl = baseUrl + "/customDisplayControl/views/receivedPacsImages.html?v=20261118_v2";

        var getPatientId = function () {
            return ($scope.patient && ($scope.patient.identifier || $scope.patient.primaryIdentifier)) || "";
        };

        var getPatientUuid = function () {
            return ($scope.patient && $scope.patient.uuid) || "";
        };

        $scope.openOviyamAll = function () {
            var pid = getPatientId();
            if (pid) {
                $window.open('/oviyam2/viewer.html?patientID=' + encodeURIComponent(pid), '_blank');
            } else {
                $window.open('/oviyam2/', '_blank');
            }
        };

        $scope.openInOviyam = function (order) {
            var pid = getPatientId();
            var url = '/oviyam2/viewer.html?patientID=' + encodeURIComponent(pid);
            if (order && order.orderNumber) {
                url += '&accessionNumber=' + encodeURIComponent(order.orderNumber);
            }
            if (order && order.studyInstanceUID) {
                url += '&studyUID=' + encodeURIComponent(order.studyInstanceUID);
            }
            $window.open(url, '_blank');
        };

        var loadData = function () {
            $scope.loading = true;
            var patientUuid = getPatientUuid();
            var patientId = getPatientId();

            if (!patientUuid) {
                $scope.loading = false;
                $scope.orders = [];
                return $q.when([]);
            }

            var orderTypeUuid = null;
            try {
                if (orderTypeService && typeof orderTypeService.getOrderTypeUuid === 'function') {
                    orderTypeUuid = orderTypeService.getOrderTypeUuid('Radiology Order');
                }
            } catch (e) {
                console.warn("Could not get Radiology Order type uuid from service", e);
            }

            var orderParams = {
                patientUuid: patientUuid,
                includeObs: true,
                numberOfVisits: 50
            };
            if (orderTypeUuid) {
                orderParams.orderTypeUuid = orderTypeUuid;
            }

            var ordersPromise = orderService.getOrders(orderParams).catch(function (err) {
                console.warn("Error fetching radiology orders", err);
                return { data: [] };
            });

            var pacsPromise = ($scope.config && $scope.config.enablePacsSearch && pacsService && typeof pacsService.search === 'function' && patientId) ?
                pacsService.search(patientId).catch(function () { return { data: [] }; }) :
                $q.when({ data: [] });

            return $q.all([ordersPromise, pacsPromise]).then(function (results) {
                var rawOrders = (results[0] && results[0].data) || [];
                var pacsStudies = (results[1] && results[1].data) || [];
                $scope.pacsStudies = pacsStudies;
                $scope.hasStudies = pacsStudies && pacsStudies.length > 0;

                var orderList = Array.isArray(rawOrders) ? rawOrders : [];

                if (!orderTypeUuid) {
                    orderList = orderList.filter(function (o) {
                        return (o.orderType && o.orderType.name === 'Radiology Order') ||
                               (o.concept && o.concept.conceptClass && o.concept.conceptClass.name === 'Radiology');
                    });
                }

                orderList.forEach(function (order) {
                    order.hasImage = false;
                    order.displayName = (order.concept && (order.concept.shortName || order.concept.name)) || order.orderNumber || "Radiology Order";
                    if (order.provider && order.provider.display) {
                        order.providerName = order.provider.display;
                    }
                    if (pacsStudies && pacsStudies.length > 0) {
                        var matchingStudy = pacsStudies.find(function (rs) {
                            if (!rs.identifier) return false;
                            var matches = rs.identifier.filter(function (rsi) {
                                return pacsService.getAccessionNumber(rsi) === order.orderNumber;
                            });
                            return matches && matches.length > 0;
                        });
                        if (matchingStudy) {
                            order.hasImage = true;
                            order.studyInstanceUID = matchingStudy.id;
                        }
                    }
                });

                orderList.sort(function (a, b) {
                    var da = new Date(a.dateActivated || a.orderDate || 0);
                    var db = new Date(b.dateActivated || b.orderDate || 0);
                    return db - da;
                });

                $scope.orders = orderList;
                $scope.loading = false;
            }).catch(function () {
                $scope.loading = false;
            });
        };

        $scope.refreshData = function () {
            spinner.forPromise(loadData(), element);
        };

        $scope.$watch('patient.uuid', function (newVal) {
            if (newVal) {
                $scope.refreshData();
            }
        });

        $scope.refreshData();
    };

    return {
        restrict: 'E',
        link: link,
        scope: {
            patient: "=",
            config: "=?"
        },
        template: '<ng-include src="contentUrl"/>'
    };
}]).directive('admissionDepositBanner', ['$http', '$rootScope', '$stateParams', function ($http, $rootScope, $stateParams) {
    return {
        restrict: 'E',
        scope: {
            patient: '=',
            config: '=?'
        },
        templateUrl: '/bahmni_config/openmrs/apps/customDisplayControl/views/admissionDepositBanner.html',
        link: function ($scope) {
            $scope.depositInfo = null;

            function resolveVisitUuid() {
                if ($stateParams && $stateParams.visitUuid) {
                    return $http.get('/billing-bridge/api/admission-balance/' + encodeURIComponent($stateParams.visitUuid), {
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    })
                        .then(function (r) {
                            $scope.depositInfo = r.data;
                            $rootScope.admissionDepositInfo = r.data;
                            $rootScope.admissionDepositExhausted = !!(r.data && r.data.is_exhausted);
                        }).catch(function () { $scope.depositInfo = null; });
                }
                if (!$scope.patient || !$scope.patient.uuid) {
                    return;
                }
                return $http.get('/openmrs/ws/rest/v1/visit', {
                    params: { patient: $scope.patient.uuid, includeInactive: false, v: 'custom:(uuid)' },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).then(function (vResp) {
                    var visits = (vResp.data && vResp.data.results) || [];
                    if (!visits.length) {
                        $scope.depositInfo = null;
                        return;
                    }
                    return $http.get('/billing-bridge/api/admission-balance/' + encodeURIComponent(visits[0].uuid), {
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    })
                        .then(function (r) {
                            $scope.depositInfo = r.data;
                            $rootScope.admissionDepositInfo = r.data;
                            $rootScope.admissionDepositExhausted = !!(r.data && r.data.is_exhausted);
                        }).catch(function () { $scope.depositInfo = null; });
                }).catch(function () { $scope.depositInfo = null; });
            }

            $scope.refreshDeposit = function () {
                resolveVisitUuid();
            };

            $scope.$watch('patient.uuid', function (val) {
                if (val) {
                    resolveVisitUuid();
                }
            });
            resolveVisitUuid();
        }
    };
}]);

(function () {
    var CERT_CONCEPT_UUID = 'c3a7f1e0-7c1b-4b6d-9f4e-202612010001';
    var LOCK_HOURS = 24;
    var LOCK_MS = LOCK_HOURS * 60 * 60 * 1000;
    var TYPES = [
        { id: 'sick_leave', label: 'Medical / Sick Leave', icon: 'fa-file-text-o' },
        { id: 'medical_fitness', label: 'Medical Fitness (Pre-Employment)', icon: 'fa-stethoscope' },
        { id: 'death', label: 'Death Notification', icon: 'fa-heartbeat' },
        { id: 'birth', label: 'Birth Certificate', icon: 'fa-child' },
        { id: 'general', label: 'General / Other Certificate', icon: 'fa-certificate' }
    ];
    var FITNESS_SYSTEMS = [
        { key: 'generalAppearance', label: 'General Appearance & Skin', options: ['Normal', 'Abnormal'] },
        { key: 'visualAcuity', label: 'Visual Acuity (R / L)', options: ['Normal', 'Abnormal', 'Corrected'] },
        { key: 'colorVision', label: 'Color Vision (Ishihara)', options: ['Normal', 'Deficient'] },
        { key: 'entHearing', label: 'ENT & Hearing (R / L)', options: ['Normal', 'Abnormal'] },
        { key: 'dentalOral', label: 'Dental & Oral Cavity', options: ['Normal', 'Abnormal'] },
        { key: 'cardiovascular', label: 'Cardiovascular System', options: ['Normal', 'Abnormal'] },
        { key: 'respiratory', label: 'Respiratory System', options: ['Normal', 'Abnormal'] },
        { key: 'abdomenHernia', label: 'Abdomen & Hernia Check', options: ['Normal', 'Abnormal'] },
        { key: 'musculoskeletal', label: 'Musculoskeletal & Spine', options: ['Normal', 'Abnormal'] },
        { key: 'neurological', label: 'Neurological & Mental Status', options: ['Normal', 'Abnormal'] }
    ];
    var FITNESS_LABS = [
        { key: 'cbc', label: 'Complete Blood Count (CBC)', options: ['N/A', 'Normal', 'Abnormal'] },
        { key: 'urinalysisGlucose', label: 'Urinalysis & Blood Glucose', options: ['N/A', 'Normal', 'Abnormal'] },
        { key: 'hbsAgHcv', label: 'HBsAg / Anti-HCV Screening', options: ['N/A', 'Non-React', 'React'] },
        { key: 'vdrlHiv', label: 'VDRL / RPR & HIV (with consent)', options: ['N/A', 'Non-React', 'React'] },
        { key: 'cxr', label: 'Chest X-Ray (CXR)', options: ['N/A', 'Normal', 'Abnormal'] },
        { key: 'ecgAudioSpiro', label: 'ECG / Audiometry / Spirometry', options: ['N/A', 'Normal', 'Abnormal'] },
        { key: 'stoolWidal', label: 'Stool Exam / Widal / Typhoid', options: ['N/A', 'Normal', 'Abnormal'] },
        { key: 'urineDrugPreg', label: 'Urine Drug / Pregnancy Screen', options: ['N/A', 'Neg', 'Pos'] }
    ];

    var getTypeLabel = function (typeId, customTitle) {
        if (typeId === 'general' && customTitle) return customTitle;
        var found = TYPES.find(function (t) { return t.id === typeId; });
        return found ? found.label : 'Medical Certificate';
    };

    var defaultSystemsMap = function () {
        var m = {};
        FITNESS_SYSTEMS.forEach(function (s) { m[s.key] = { status: s.options[0], remarks: '' }; });
        return m;
    };

    var defaultLabsMap = function () {
        var m = {};
        FITNESS_LABS.forEach(function (l) { m[l.key] = { status: l.options[0], remarks: '' }; });
        return m;
    };

    var formatDualDate = function (val, $filter) {
        if (!val) return '';
        try {
            if ($filter) return $filter('bahmniDate')(val);
        } catch (e) {}
        return String(val);
    };

    var formatDateTimeDual = function (val, $filter) {
        if (!val) return '';
        var datePart = formatDualDate(val, $filter);
        var d = (val instanceof Date) ? val : new Date(val);
        if (!isNaN(d.getTime())) {
            var timePart = '';
            try {
                if ($filter) timePart = $filter('date')(d, 'hh:mm a');
            } catch (e) {}
            if (!timePart) {
                var hh = d.getHours();
                var mm = d.getMinutes();
                var ap = hh >= 12 ? 'PM' : 'AM';
                var h12 = hh % 12 || 12;
                timePart = (h12 < 10 ? '0' : '') + h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap;
            }
            return datePart ? (datePart + ' ' + timePart) : timePart;
        }
        return datePart;
    };

    var getLockInfo = function (createdAt, nowMs) {
        var curMs = (typeof nowMs === 'number' && !isNaN(nowMs)) ? nowMs : Date.now();
        var createdMs = createdAt ? new Date(createdAt).getTime() : NaN;
        if (isNaN(createdMs)) {
            return {
                isLocked: false,
                createdAtIso: '',
                lockAtIso: '',
                remainingMs: LOCK_MS,
                remainingLabel: LOCK_HOURS + 'h left'
            };
        }
        var elapsed = curMs - createdMs;
        var isLocked = elapsed >= LOCK_MS;
        var remainingMs = isLocked ? 0 : Math.max(0, LOCK_MS - Math.max(0, elapsed));
        var remainingLabel = 'Locked (>24h)';
        if (!isLocked) {
            var totalMins = Math.ceil(remainingMs / 60000);
            var hrs = Math.floor(totalMins / 60);
            var mins = totalMins % 60;
            remainingLabel = hrs > 0 ? (hrs + 'h ' + mins + 'm left') : (mins + 'm left');
        }
        return {
            isLocked: isLocked,
            createdAtIso: new Date(createdMs).toISOString(),
            lockAtIso: new Date(createdMs + LOCK_MS).toISOString(),
            remainingMs: remainingMs,
            remainingLabel: remainingLabel
        };
    };

    var summarizeCertificate = function (p, $filter) {
        if (!p || !p.data) return '';
        var d = p.data;
        if (p.type === 'sick_leave') {
            var parts = [];
            if (d.diagnosisImpression) parts.push(d.diagnosisImpression);
            if (d.restDays) parts.push('Rest: ' + d.restDays + ' day(s)');
            if (d.medicalStatus) parts.push(d.medicalStatus.replace(/_/g, ' '));
            return parts.join(' | ') || 'Sick Leave / Medical Certificate';
        }
        if (p.type === 'medical_fitness') {
            var resMap = { FIT: 'Fit for Duty', FIT_ACCOMMODATION: 'Fit with Accommodations', TEMP_UNFIT: 'Temporarily Unfit', UNFIT: 'Medically Unfit' };
            return [resMap[d.fitnessResult] || d.fitnessResult, d.employer, d.position].filter(Boolean).join(' | ');
        }
        if (p.type === 'death') {
            return [d.immediateCause || d.underlyingCause, d.mannerOfDeath, d.dateOfDeath ? formatDualDate(d.dateOfDeath, $filter) : ''].filter(Boolean).join(' | ') || 'Death Notification';
        }
        if (p.type === 'birth') {
            return [d.newbornSex, d.birthWeightGrams ? (d.birthWeightGrams + 'g') : '', d.deliveryMode, d.birthDate ? formatDualDate(d.birthDate, $filter) : ''].filter(Boolean).join(' | ') || 'Birth Certificate';
        }
        return d.recipientPurpose || (d.clinicalStatement ? d.clinicalStatement.substring(0, 70) : 'Medical Certificate');
    };

    var resolveObsCreatorName = function (obs, fallbackName) {
        if (obs && obs.creator) {
            var creatorPerson = obs.creator.person && obs.creator.person.display;
            if (creatorPerson) return creatorPerson;
            if (obs.creator.display) return obs.creator.display;
        }
        if (obs && obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
            var ep = obs.encounter.encounterProviders[0];
            var epName = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || '';
            if (epName) return epName;
        }
        return fallbackName || 'Clinician';
    };

    var parseObsList = function (rawResults, activeVisitUuid, $filter) {
        var list = [];
        (rawResults || []).forEach(function (obs) {
            if (!obs || obs.voided || !obs.value) return;
            var p = null;
            try {
                p = typeof obs.value === 'string' ? JSON.parse(obs.value) : obs.value;
            } catch (e) { p = null; }
            if (!p || !p.type || p.isAuditRecord || p.type === 'audit_archive') return;
            var encVisitUuid = (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid) ? obs.encounter.visit.uuid : null;
            var clinician = p.issuedBy || '';
            if (!clinician && obs.encounter && obs.encounter.encounterProviders && obs.encounter.encounterProviders.length > 0) {
                var ep = obs.encounter.encounterProviders[0];
                clinician = (ep.provider && ep.provider.person && ep.provider.person.display) || (ep.provider && ep.provider.display) || '';
            }
            if (!clinician && obs.creator) {
                clinician = (obs.creator.person && obs.creator.person.display) || obs.creator.display || '';
            }
            var createdAt = p.createdAt || p.savedAt || obs.obsDatetime;
            var createdBy = p.createdBy || resolveObsCreatorName(obs, clinician);
            var certNo = p.certificateNumber || (p.data && p.data.serialNumber) || '—';
            var typeLabel = getTypeLabel(p.type, p.data && p.data.customTitle);
            var summary = summarizeCertificate(p, $filter);
            var lockInfo = getLockInfo(createdAt);
            var auditLog = (Array.isArray(p.auditLog) && p.auditLog.length > 0)
                ? angular.copy(p.auditLog)
                : [{
                    action: 'Created',
                    by: createdBy,
                    at: createdAt,
                    certificateNumber: certNo,
                    typeLabel: typeLabel,
                    details: summary
                }];
            p.createdAt = createdAt;
            p.createdBy = createdBy;
            p.auditLog = angular.copy(auditLog);

            list.push({
                obsUuid: obs.uuid,
                encounterUuid: (obs.encounter && obs.encounter.uuid) ? obs.encounter.uuid : null,
                obsDatetime: obs.obsDatetime,
                createdAt: createdAt,
                createdBy: createdBy,
                createdAtDisplay: formatDateTimeDual(createdAt, $filter),
                isLocked: lockInfo.isLocked,
                lockLabel: lockInfo.remainingLabel,
                lockRemainingMs: lockInfo.remainingMs,
                auditLog: auditLog,
                visitUuid: encVisitUuid,
                isCurrentVisit: !!(activeVisitUuid && encVisitUuid === activeVisitUuid),
                type: p.type,
                typeLabel: typeLabel,
                certificateNumber: certNo,
                issueDateDisplay: formatDualDate(p.issueDate || obs.obsDatetime, $filter),
                issuedBy: clinician || 'Clinician',
                summary: summary,
                raw: p
            });
        });
        list.sort(function (a, b) {
            return new Date(b.obsDatetime).getTime() - new Date(a.obsDatetime).getTime();
        });
        return list;
    };

    var parseAuditLog = function (rawResults, $filter) {
        var entries = [];
        var seen = {};
        var addEntry = function (e) {
            if (!e || !e.action) return;
            var key = [e.action, e.at || '', e.certificateNumber || '', e.by || ''].join('|');
            if (seen[key]) return;
            seen[key] = true;
            entries.push({
                action: e.action,
                by: e.by || 'Unknown User',
                at: e.at || '',
                atDisplay: formatDateTimeDual(e.at, $filter),
                certificateNumber: e.certificateNumber || '—',
                typeLabel: e.typeLabel || 'Certificate',
                details: e.details || ''
            });
        };

        (rawResults || []).forEach(function (obs) {
            if (!obs || obs.voided || !obs.value) return;
            var p = null;
            try {
                p = typeof obs.value === 'string' ? JSON.parse(obs.value) : obs.value;
            } catch (e) { p = null; }
            if (!p) return;

            if (p.isAuditRecord || p.type === 'audit_archive') {
                (p.entries || []).forEach(addEntry);
                return;
            }
            if (!p.type) return;

            if (Array.isArray(p.auditLog) && p.auditLog.length > 0) {
                p.auditLog.forEach(addEntry);
            } else {
                addEntry({
                    action: 'Created',
                    by: p.createdBy || resolveObsCreatorName(obs, p.issuedBy),
                    at: p.createdAt || p.savedAt || obs.obsDatetime,
                    certificateNumber: p.certificateNumber || (p.data && p.data.serialNumber) || '—',
                    typeLabel: getTypeLabel(p.type, p.data && p.data.customTitle),
                    details: summarizeCertificate(p, $filter)
                });
            }
        });

        entries.sort(function (a, b) {
            return (new Date(b.at).getTime() || 0) - (new Date(a.at).getTime() || 0);
        });
        return entries;
    };

    var loadBranding = function ($http) {
        var applyData = function (b) {
            b = b || {};
            return {
                name: b.facilityName || 'Boru meda General Hospital',
                address: b.address || '',
                phone: b.phone || '',
                email: b.email || '',
                website: b.website || '',
                region: b.region || 'Amhara',
                zone: b.zone || 'South Wollo',
                woreda: b.woreda || 'Dessie',
                logo: b.printLogoUrl || b.mainLogoUrl || '/bahmni/images/bahmniLogo.png'
            };
        };
        return $http.get('/backup-api/branding', { ignoreErrors: true }).then(function (res) {
            if (res && res.data && res.data.facilityName) {
                return applyData(res.data);
            }
            return $http.get('/bahmni_config/openmrs/apps/branding.json?v=' + Date.now(), { ignoreErrors: true }).then(function (r2) {
                return applyData(r2.data);
            }, function () { return applyData({}); });
        }, function () {
            return $http.get('/bahmni_config/openmrs/apps/branding.json?v=' + Date.now(), { ignoreErrors: true }).then(function (r2) {
                return applyData(r2.data);
            }, function () { return applyData({}); });
        });
    };

    var prepareForPrint = function (payload, hospitalInfo, patient, $filter) {
        var c = angular.copy(payload || {});
        var d = c.data || {};
        c.hospitalLogo = (hospitalInfo && hospitalInfo.logo) || '/bahmni/images/bahmniLogo.png';
        c.hospitalName = (hospitalInfo && hospitalInfo.name) || c.hospitalName || 'Boru meda General Hospital';
        c.hospitalAddress = (hospitalInfo && hospitalInfo.address) || c.hospitalAddress || '';
        c.hospitalPhone = (hospitalInfo && hospitalInfo.phone) || c.hospitalPhone || '';
        c.hospitalEmail = (hospitalInfo && hospitalInfo.email) || c.hospitalEmail || '';
        c.hospitalRegion = (hospitalInfo && hospitalInfo.region) || '';
        c.hospitalZone = (hospitalInfo && hospitalInfo.zone) || '';
        c.hospitalWoreda = (hospitalInfo && hospitalInfo.woreda) || '';
        c.issueDateDisplay = formatDualDate(c.issueDate || new Date(), $filter);
        var fullIssue = c.issueDateDisplay || '';
        var ethMatch = fullIssue.match(/\(([^)]+)\)/);
        c.issueEthDate = ethMatch ? ethMatch[1] : '';
        c.issueGregDate = fullIssue.replace(/\s*\([^)]+\)/, '').trim();
        c.patient = c.patient || {};
        if (patient) {
            if (!c.patient.name) c.patient.name = patient.name;
            if (!c.patient.identifier) c.patient.identifier = patient.identifier;
            if (!c.patient.gender) c.patient.gender = patient.gender;
            if (!c.patient.ageDisplay) {
                c.patient.ageDisplay = patient.birthdate ? $filter('dateToAge')(patient.birthdate) : (patient.age ? (patient.age + ' Years') : '');
            }
            if (!c.patient.birthdateDisplay && patient.birthdate) {
                c.patient.birthdateDisplay = formatDualDate(patient.birthdate, $filter);
            }
        }
        d.examinedDateDisplay = formatDualDate(d.examinedDate, $filter);
        d.admittedFromDisplay = formatDualDate(d.admittedFrom, $filter);
        d.admittedToDisplay = formatDualDate(d.admittedTo, $filter);
        d.leaveFromDisplay = formatDualDate(d.leaveFrom, $filter);
        d.leaveToDisplay = formatDualDate(d.leaveTo, $filter);
        d.returnDateDisplay = formatDualDate(d.returnDate, $filter);
        d.reevaluateDateDisplay = formatDualDate(d.reevaluateDate, $filter);
        d.dateOfDeathDisplay = formatDualDate(d.dateOfDeath, $filter);
        var deathEthMatch = (d.dateOfDeathDisplay || '').match(/\(([^)]+)\)/);
        d.deathEthDate = deathEthMatch ? deathEthMatch[1] : '';
        d.deathGregDate = (d.dateOfDeathDisplay || '').replace(/\s*\([^)]+\)/, '').trim();
        d.deathDobDisplay = formatDualDate(d.deathDob, $filter);
        d.birthDateDisplay = formatDualDate(d.birthDate, $filter);

        var sysMap = angular.extend(defaultSystemsMap(), d.fitnessSystems || {});
        var labMap = angular.extend(defaultLabsMap(), d.fitnessLabs || {});
        c.fitnessSystemPairs = [];
        for (var i = 0; i < 5; i++) {
            var sL = FITNESS_SYSTEMS[i];
            var sR = FITNESS_SYSTEMS[i + 5];
            c.fitnessSystemPairs.push({
                left: angular.extend({ label: sL.label }, sysMap[sL.key] || {}),
                right: angular.extend({ label: sR.label }, sysMap[sR.key] || {})
            });
        }
        c.fitnessLabPairs = [];
        for (var j = 0; j < 4; j++) {
            var lL = FITNESS_LABS[j];
            var lR = FITNESS_LABS[j + 4];
            c.fitnessLabPairs.push({
                left: angular.extend({ label: lL.label }, labMap[lL.key] || {}),
                right: angular.extend({ label: lR.label }, labMap[lR.key] || {})
            });
        }
        c.data = d;
        return c;
    };

    window.BahmniCertificateHelper = {
        CONCEPT_UUID: CERT_CONCEPT_UUID,
        LOCK_HOURS: LOCK_HOURS,
        LOCK_MS: LOCK_MS,
        TYPES: TYPES,
        FITNESS_SYSTEMS: FITNESS_SYSTEMS,
        FITNESS_LABS: FITNESS_LABS,
        getTypeLabel: getTypeLabel,
        defaultSystemsMap: defaultSystemsMap,
        defaultLabsMap: defaultLabsMap,
        formatDualDate: formatDualDate,
        formatDateTimeDual: formatDateTimeDual,
        getLockInfo: getLockInfo,
        summarizeCertificate: summarizeCertificate,
        parseObsList: parseObsList,
        parseAuditLog: parseAuditLog,
        prepareForPrint: prepareForPrint,
        loadBranding: loadBranding
    };
})();

angular.module('bahmni.common.displaycontrol.custom')
    .directive('patientCertificates', ['$http', '$rootScope', '$stateParams', '$filter', 'appService', 'printer', 'spinner',
        function ($http, $rootScope, $stateParams, $filter, appService, printer, spinner) {
            return {
                restrict: 'E',
                scope: {
                    section: '=',
                    patient: '=',
                    visitUuid: '=?',
                    visitSummary: '=?'
                },
                templateUrl: function () {
                    return '/bahmni_config/openmrs/apps/customDisplayControl/views/patientCertificates.html?v=20261201j';
                },
                link: function ($scope) {
                    var H = window.BahmniCertificateHelper;
                    $scope.certificates = [];
                    $scope.loading = true;
                    $scope.showAll = false;
                    $scope.hospitalInfo = {
                        name: 'BORU MEDA GENERAL HOSPITAL',
                        address: '',
                        phone: '',
                        logo: '../images/bahmniLogo.png'
                    };

                    var getPatientUuid = function () {
                        return ($scope.patient && $scope.patient.uuid) ||
                            ($stateParams && $stateParams.patientUuid) || null;
                    };
                    var getVisitUuid = function () {
                        return $scope.visitUuid ||
                            ($stateParams && $stateParams.visitUuid) ||
                            ($scope.visitSummary && $scope.visitSummary.uuid) || null;
                    };

                    var fetchCertificates = function () {
                        var ptUuid = getPatientUuid();
                        if (!ptUuid) {
                            $scope.loading = false;
                            return;
                        }
                        $scope.loading = true;
                        var vUuid = getVisitUuid();
                        $scope.isVisitView = !!vUuid;

                        var obsPromise = $http.get('/openmrs/ws/rest/v1/obs', {
                            params: {
                                patient: ptUuid,
                                concept: H.CONCEPT_UUID,
                                v: 'custom:(uuid,obsDatetime,voided,value,creator:(display,person:(display)),encounter:(uuid,encounterDatetime,visit:(uuid,startDatetime,stopDatetime),encounterProviders:(display,provider:(display,person:(display)))))'
                            },
                            withCredentials: true
                        }).then(function (res) {
                            $scope.loading = false;
                            var raw = (res.data && res.data.results) || [];
                            if ($scope.isVisitView && vUuid) {
                                raw = raw.filter(function (obs) {
                                    if (obs.encounter && obs.encounter.visit && obs.encounter.visit.uuid === vUuid) {
                                        return true;
                                    }
                                    if ($scope.visitSummary && $scope.visitSummary.startDateTime) {
                                        var vStart = new Date($scope.visitSummary.startDateTime).getTime();
                                        var vStop = $scope.visitSummary.stopDateTime ? new Date($scope.visitSummary.stopDateTime).getTime() : Date.now();
                                        var oTime = new Date(obs.obsDatetime).getTime();
                                        return oTime >= (vStart - 60000) && oTime <= (vStop + 60000);
                                    }
                                    return false;
                                });
                            }
                            $scope.certificates = H.parseObsList(raw, vUuid, $filter);
                        }).catch(function () {
                            $scope.loading = false;
                        });
                        spinner.forPromise(obsPromise);
                    };

                    H.loadBranding($http).then(function (branding) {
                        $scope.hospitalInfo = branding;
                    });

                    $scope.visibleCertificates = function () {
                        if ($scope.isVisitView || $scope.showAll) return $scope.certificates;
                        return $scope.certificates.slice(0, 5);
                    };

                    $scope.toggleShowAll = function () {
                        $scope.showAll = !$scope.showAll;
                    };

                    $scope.printCert = function (item) {
                        if (!item || !item.raw) return;
                        var printScope = $rootScope.$new();
                        printScope.printCert = H.prepareForPrint(item.raw, $scope.hospitalInfo, $scope.patient, $filter);
                        printer.printFromScope(appService.configBaseUrl() + '/customDisplayControl/views/certificatePrint.html?v=20261201i', printScope, function () {
                            printScope.$destroy();
                        });
                    };

                    $scope.$watch('patient.uuid', function (val) {
                        if (val) fetchCertificates();
                    });
                    fetchCertificates();
                }
            };
        }])
    .directive('dischargeSummaryList', ['$http', '$rootScope', function ($http, $rootScope) {
        var CONCEPT_UUID = 'd5c4a700-2026-4d15-8b10-000000000001';
        return {
            restrict: 'E',
            scope: {
                patient: '=',
                config: '=?'
            },
            templateUrl: '/bahmni_config/openmrs/apps/customDisplayControl/views/dischargeSummaryList.html',
            link: function ($scope) {
                $scope.summaries = [];
                $scope.loading = false;
                $scope.expandedUuid = null;

                var loadSummaries = function () {
                    if (!$scope.patient || !$scope.patient.uuid) return;
                    $scope.loading = true;
                    $http.get('/openmrs/ws/rest/v1/obs', {
                        params: {
                            patient: $scope.patient.uuid,
                            concept: CONCEPT_UUID,
                            v: 'custom:(uuid,obsDatetime,value,voided,creator:(display,person:(display)),encounter:(uuid,encounterDatetime,visit:(uuid)))',
                            limit: 20
                        },
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    }).then(function (resp) {
                        $scope.loading = false;
                        var rows = (resp.data && resp.data.results) || [];
                        var parsed = [];
                        rows.forEach(function (obs) {
                            if (!obs || obs.voided || !obs.value) return;
                            try {
                                var data = typeof obs.value === 'string' ? JSON.parse(obs.value) : obs.value;
                                var creator = data.savedBy || (obs.creator && ((obs.creator.person && obs.creator.person.display) || obs.creator.display)) || 'Clinician';
                                parsed.push({
                                    uuid: obs.uuid,
                                    obsDatetime: obs.obsDatetime,
                                    savedBy: creator,
                                    data: data
                                });
                            } catch (e) {}
                        });
                        parsed.sort(function (a, b) {
                            return new Date(b.obsDatetime || 0) - new Date(a.obsDatetime || 0);
                        });
                        $scope.summaries = parsed;
                        if (parsed.length && !$scope.expandedUuid) {
                            $scope.expandedUuid = parsed[0].uuid;
                        }
                    }).catch(function () {
                        $scope.loading = false;
                    });
                };

                $scope.toggleExpand = function (item) {
                    $scope.expandedUuid = ($scope.expandedUuid === item.uuid) ? null : item.uuid;
                };

                $scope.printSummary = function (item) {
                    if (!item || !item.data) return;
                    var d = item.data;
                    var pt = $scope.patient || {};
                    var esc = function (s) {
                        return String(s || '-').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
                    };
                    var html = '<!doctype html><html><head><title>Discharge Summary</title>' +
                        '<style>body{font-family:Arial,sans-serif;padding:24px;color:#222;max-width:800px;margin:0 auto;}' +
                        'h2{margin:0 0 4px 0;color:#00796B;} .meta{font-size:13px;color:#555;margin-bottom:16px;border-bottom:2px solid #00796B;padding-bottom:8px;}' +
                        '.row{display:flex;gap:20px;margin-bottom:10px;font-size:13px;} .sec{margin:12px 0;} .lbl{font-weight:bold;color:#2c3e50;font-size:13px;margin-bottom:3px;}' +
                        '.val{border:1px solid #ddd;padding:8px;border-radius:4px;font-size:13px;background:#fafafa;}</style></head><body>' +
                        '<h2>BORU MEDA GENERAL HOSPITAL — DISCHARGE SUMMARY</h2>' +
                        '<div class="meta"><strong>Patient:</strong> ' + esc(pt.name) + ' &nbsp;|&nbsp; <strong>ID:</strong> ' + esc(pt.identifier) + ' &nbsp;|&nbsp; <strong>Ward:</strong> ' + esc(d.wardName) + '</div>' +
                        '<div class="row"><div><strong>Admission Date:</strong> ' + esc(d.admissionDate) + '</div><div><strong>Discharge Date:</strong> ' + esc(d.dischargeDate) + '</div><div><strong>Condition:</strong> ' + esc(d.conditionAtDischarge) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Admission Diagnosis</div><div class="val">' + esc(d.admissionDiagnosis) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Final / Discharge Diagnosis</div><div class="val">' + esc(d.dischargeDiagnosis) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Hospital Course / Clinical Summary</div><div class="val">' + esc(d.hospitalCourse) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Procedures &amp; Treatment Given</div><div class="val">' + esc(d.proceduresAndTreatment) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Key Investigations</div><div class="val">' + esc(d.investigationsSummary) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Discharge Medications</div><div class="val">' + esc(d.dischargeMedications) + '</div></div>' +
                        '<div class="sec"><div class="lbl">Follow-up Plan &amp; Instructions</div><div class="val">' + esc(d.followUpPlan) + (d.followUpDate ? '<br><strong>Follow-up Date:</strong> ' + esc(d.followUpDate) : '') + '</div></div>' +
                        '<div style="margin-top:24px;font-size:12px;color:#555;">Prepared by: ' + esc(item.savedBy) + '</div>' +
                        '</body></html>';
                    var w = window.open('', '_blank', 'width=850,height=700');
                    if (w) {
                        w.document.open();
                        w.document.write(html);
                        w.document.close();
                        w.focus();
                        w.print();
                    }
                };

                $scope.$watch('patient.uuid', function (val) {
                    if (val) loadSummaries();
                });
                $rootScope.$on('bahmni:dischargeSummaryUpdated', loadSummaries);
                loadSummaries();
            }
        };
    }]);