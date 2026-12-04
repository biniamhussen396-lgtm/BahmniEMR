'use strict';

angular.module('bahmni.clinical')
    .controller('VisitController', ['$scope', '$state', '$rootScope', '$q', '$http', 'encounterService', '$window', 'clinicalAppConfigService', 'configurations', 'visitSummary', '$timeout', 'printer', 'visitConfig', 'visitHistory', '$stateParams', 'locationService', 'visitService', 'appService', 'diagnosisService', 'observationsService', 'allergyService', 'auditLogService', 'sessionService', '$location', 'ethiopianGregorianService', '$filter', 'spinner', '$translate', 'conceptGroupFormatService', 'formService',
        function ($scope, $state, $rootScope, $q, $http, encounterService, $window, clinicalAppConfigService, configurations, visitSummary, $timeout, printer, visitConfig, visitHistory, $stateParams, locationService, visitService, appService, diagnosisService, observationsService, allergyService, auditLogService, sessionService, $location, ethiopianGregorianService, $filter, spinner, $translate, conceptGroupFormatService, formService) {
            function handleLogoutShortcut (event) {
                if ((event.metaKey || event.ctrlKey) && event.key === $rootScope.quickLogoutComboKey) {
                    $scope.ipdDashboard.hostApi.onLogOut();
                }
            }
            function cleanup () {
                $window.removeEventListener('keydown', handleLogoutShortcut);
            }
            $window.addEventListener('keydown', handleLogoutShortcut);
            $scope.$on('$destroy', cleanup);
            var encounterTypeUuid = configurations.encounterConfig().getPatientDocumentEncounterTypeUuid();
            $scope.documentsPromise = encounterService.getEncountersForEncounterType($scope.patient.uuid, encounterTypeUuid).then(function (response) {
                return new Bahmni.Clinical.PatientFileObservationsMapper().map(response.data.results);
            });
            $scope.currentVisitUrl = $state.current.views['dashboard-content'].templateUrl ||
                $state.current.views['print-content'].templateUrl;
            var showProviderInfo = appService.getAppDescriptor().getConfigValue('showProviderInfoinVisits');
            $scope.showProviderInfo = showProviderInfo !== false ? true : showProviderInfo;
            $scope.visitHistory = visitHistory; // required as this visit needs to be overridden when viewing past visits
            $scope.visitSummary = visitSummary;
            $scope.visitTabConfig = visitConfig;
            $scope.showTrends = true;
            $scope.patientUuid = $stateParams.patientUuid;
            $scope.visitUuid = $stateParams.visitUuid;
            $scope.isActiveIpdVisit = $scope.visitSummary.visitType === "IPD";
            $scope.isIpdReadMode = true;
            if ($scope.visitSummary.stopDateTime === null) {
                $scope.isIpdReadMode = false;
            }
            $scope.ipdDashboard = {
                hostData: {
                    patient: {uuid: $scope.patientUuid},
                    visitSummary: $scope.visitSummary,
                    forDate: new Date().toUTCString(),
                    provider: $rootScope.currentProvider,
                    currentUser: $rootScope.currentUser,
                    visitUuid: $scope.visitUuid,
                    isReadMode: $scope.isIpdReadMode,
                    source: $location.search().source
                },
                hostApi: {
                    navigation: {
                        visitSummary: function () {
                            const visitSummaryUrl = $state.href('patient.dashboard.visit', {visitUuid: $scope.visitUuid});
                            $window.open(visitSummaryUrl, '_blank');
                        }
                    },
                    onLogOut: function () {
                        auditLogService.log(undefined, 'USER_LOGOUT_SUCCESS', undefined, 'MODULE_LABEL_LOGOUT_KEY').then(function () {
                            sessionService.destroy().then(
                                function () {
                                    $window.location = "../home/index.html#/login";
                                });
                        });
                    },
                    handleAuditEvent: function (patientUuid, eventType, messageParams, module) {
                        return auditLogService.log(patientUuid, eventType, messageParams, module);
                    }
                }
            };
            var tab = $stateParams.tab;
            var encounterTypes = visitConfig.currentTab.encounterContext ? visitConfig.currentTab.encounterContext.filterEncounterTypes : null;
            visitService.getVisit($scope.visitUuid, 'custom:(uuid,visitType,startDatetime,stopDatetime,encounters:(uuid,encounterDatetime,provider:(display),encounterType:(display)))').then(function (response) {
                if (response.data && response.data.encounters) {
                    var encounters = response.data.encounters;
                    if (encounterTypes) {
                        encounters = encounters.filter(function (enc) {
                            return encounterTypes.includes(enc.encounterType.display);
                        });
                    }
                    encounters = encounters.sort(function (a, b) {
                        return a.encounterDatetime.localeCompare(b.encounterDatetime);
                    });
                    if (encounters && encounters.length > 0) {
                        $scope.providerNames = encounters[0].provider && encounters[0].provider.display ? encounters[0].provider.display : null;
                    }
                }
            });

            $scope.isNumeric = function (value) {
                return $.isNumeric(value);
            };

            $scope.toggle = function (item) {
                item.show = !item.show;
            };
            $scope.isEmpty = function (notes) {
                if (notes) {
                    return notes.trim().length < 2;
                }
                return true;
            };
            $scope.testResultClass = function (line) {
                var style = {};
                if ($scope.pendingResults(line)) {
                    style["pending-result"] = true;
                }
                if (line.isSummary) {
                    style["header"] = true;
                }
                return style;
            };

            $scope.pendingResults = function (line) {
                return line.isSummary && !line.hasResults && line.name !== "";
            };

            $scope.displayDate = function (date) {
                return moment(date).format("DD-MMM-YYYY");
            };

            $scope.$on("event:printVisitTab", function () {
                var printConfig = $scope.visitTabConfig.currentTab.printing;
                var templateUrl = printConfig.templateUrl;
                if (templateUrl) {
                    var promises = [];
                    $scope.diagnosesCodes = "";
                    $scope.observationsEntries = [];

                    if (printConfig.observationsConcepts !== undefined) {
                        var promise = $q.all([diagnosisService.getPatientDiagnosis($stateParams.patientUuid), observationsService.fetch($stateParams.patientUuid, printConfig.observationsConcepts, "latest", null, null, null, null, null)]).then(function (response) {
                            const diagnoses = response[0].data;
                            $scope.observationsEntries = response[1].data;
                            angular.forEach(diagnoses, function (diagnosis) {
                                if (diagnosis.order === printConfig.printDiagnosis.order &&
                                    diagnosis.certainty === printConfig.printDiagnosis.certainity) {
                                    if ($scope.diagnosesCodes.length > 0) {
                                        $scope.diagnosesCodes += ", ";
                                    }
                                    if (diagnosis.codedAnswer !== null && diagnosis.codedAnswer.mappings.length !== 0) {
                                        $scope.diagnosesCodes += diagnosis.codedAnswer.mappings[0].code + " - " + diagnosis.codedAnswer.name;
                                    }
                                    else if (diagnosis.codedAnswer !== null && diagnosis.codedAnswer.mappings.length == 0) {
                                        $scope.diagnosesCodes += diagnosis.codedAnswer.name;
                                    }
                                    else if (diagnosis.codedAnswer == null && diagnosis.freeTextAnswer !== null) {
                                        $scope.diagnosesCodes += diagnosis.freeTextAnswer;
                                    }
                                }
                            });
                        });
                        promises.push(promise);
                    }

                    $scope.allergies = "";
                    var allergyPromise = allergyService.fetchAndProcessAllergies($scope.patient.uuid).then(function (allergies) {
                        $scope.allergies = allergies;
                    });
                    promises.push(allergyPromise);

                    Promise.all(promises).then(function () {
                        $scope.additionalInfo = {};
                        $scope.additionalInfo.visitSummary = $scope.visitSummary;
                        $scope.additionalInfo.currentDate = new Date();
                        $scope.additionalInfo.facilityLocation = $rootScope.facilityLocation;
                        var tabName = printConfig.header.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g, function (match, chr) {
                            return chr.toUpperCase();
                        }).replace(/^[a-z]/, function (match) {
                            return match.toUpperCase();
                        });
                        $scope.pageTitle = $scope.patient.givenName + $scope.patient.familyName + "_" + $scope.patient.identifier + "_" + tabName;
                        printer.printFromScope(templateUrl, $scope);
                    }).catch(function (error) {
                        console.error("Error fetching details for print: ", error);
                    });
                } else {
                    $scope.printA4();
                }
            });

            $scope.$on("event:clearVisitBoard", function () {
                $scope.clearBoard = true;
                $timeout(function () {
                    $scope.clearBoard = false;
                });
            });

            $scope.loadVisit = function (visitUuid) {
                $state.go('patient.dashboard.visit', {visitUuid: visitUuid});
            };

            var getCertificateHeader = function () {
                $scope.certificateHeader = {};
                return locationService.getAllByTag("Login Location").then(function (response) {
                    var locations = response.data.results;
                    if (locations !== null && locations.length > 0) {
                        $scope.certificateHeader.name = locations[0].name;
                        if (locations[0].attributes && locations[0].attributes.length > 0) {
                            var attributeDisplay = locations[0].attributes[0].display.split(": ");
                            if (attributeDisplay[0] === Bahmni.Clinical.Constants.certificateHeader) {
                                $scope.certificateHeader.address = attributeDisplay[1];
                            }
                        }
                    }
                });
            };

            var printOnPrint = function () {
                if ($stateParams.print) {
                    printer.printFromScope("common/views/visitTabPrint.html", $scope, function () {
                        window.close();
                    });
                }
            };

            var getTab = function () {
                if (tab) {
                    for (var tabIndex in $scope.visitTabConfig.tabs) {
                        if ($scope.visitTabConfig.tabs[tabIndex].title === tab) {
                            return $scope.visitTabConfig.tabs[tabIndex];
                        }
                    }
                }
                return $scope.visitTabConfig.getFirstTab();
            };

            var DateUtil = Bahmni.Common.Util.DateUtil;

            $scope.searchFilter = {
                query: "",
                fromDate: null,
                toDate: null,
                fromTime: null,
                toTime: null
            };
            $scope.visibleSectionsCount = 0;
            $scope.formattedFromEthDate = "";
            $scope.formattedFromGregDate = "";
            $scope.formattedToEthDate = "";
            $scope.formattedToGregDate = "";
            $scope.formattedFromTime = "";
            $scope.formattedToTime = "";
            $scope.formattedDateRangeDisplay = "";
            $scope.formattedTimeRangeDisplay = "";

            $scope.isDateTimeRangeActive = function () {
                return DateUtil.hasDateTimeRange($scope.searchFilter);
            };

            $scope.isFilterActive = function () {
                var sf = $scope.searchFilter;
                return !!(sf && sf.query && sf.query.trim()) || DateUtil.hasDateTimeRange(sf);
            };

            $scope.isSectionVisible = function (section, index) {
                if (!$scope.isFilterActive()) {
                    return true;
                }
                return section._visible !== false;
            };

            $scope.clearSearchText = function () {
                $scope.searchFilter.query = "";
                $scope.applyVisitSearch();
            };

            $scope.clearFromDate = function () {
                $scope.searchFilter.fromDate = null;
                $scope.applyVisitSearch();
            };

            $scope.clearToDate = function () {
                $scope.searchFilter.toDate = null;
                $scope.applyVisitSearch();
            };

            $scope.clearFromTime = function () {
                $scope.searchFilter.fromTime = null;
                $scope.applyVisitSearch();
            };

            $scope.clearToTime = function () {
                $scope.searchFilter.toTime = null;
                $scope.applyVisitSearch();
            };

            $scope.resetAllFilters = function () {
                $scope.searchFilter.query = "";
                $scope.searchFilter.fromDate = null;
                $scope.searchFilter.toDate = null;
                $scope.searchFilter.fromTime = null;
                $scope.searchFilter.toTime = null;
                $scope.formattedFromEthDate = "";
                $scope.formattedFromGregDate = "";
                $scope.formattedToEthDate = "";
                $scope.formattedToGregDate = "";
                $scope.formattedFromTime = "";
                $scope.formattedToTime = "";
                $scope.formattedDateRangeDisplay = "";
                $scope.formattedTimeRangeDisplay = "";
                $scope.applyVisitSearch();
            };

            $scope.clearVisitSearch = function () {
                $scope.resetAllFilters();
            };

            var formatSingleDateMeta = function (dateVal) {
                if (!dateVal) {
                    return { eth: "", greg: "" };
                }
                var d = new Date(dateVal);
                if (isNaN(d.getTime())) {
                    return { eth: "", greg: "" };
                }
                var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
                var pad = function (n) { return n < 10 ? '0' + n : '' + n; };
                var greg = pad(d.getDate()) + "-" + monthNames[d.getMonth()] + "-" + d.getFullYear();
                var eth = "";
                if (ethiopianGregorianService) {
                    try {
                        if (typeof ethiopianGregorianService.gregToEthMonthName === 'function') {
                            eth = ethiopianGregorianService.gregToEthMonthName(d) || "";
                        } else if (typeof ethiopianGregorianService.gregToEth === 'function') {
                            eth = ethiopianGregorianService.gregToEth(d) || "";
                        }
                    } catch (e) {
                        eth = "";
                    }
                }
                return { eth: eth, greg: greg };
            };

            var updateFormattedRangeLabels = function () {
                var fromMeta = formatSingleDateMeta($scope.searchFilter.fromDate);
                var toMeta = formatSingleDateMeta($scope.searchFilter.toDate);
                $scope.formattedFromEthDate = fromMeta.eth;
                $scope.formattedFromGregDate = fromMeta.greg;
                $scope.formattedToEthDate = toMeta.eth;
                $scope.formattedToGregDate = toMeta.greg;
                $scope.formattedFromTime = DateUtil.formatTimeHHmm($scope.searchFilter.fromTime);
                $scope.formattedToTime = DateUtil.formatTimeHHmm($scope.searchFilter.toTime);

                var fromLabel = fromMeta.greg ? (fromMeta.eth ? fromMeta.eth + " (" + fromMeta.greg + ")" : fromMeta.greg) : "";
                var toLabel = toMeta.greg ? (toMeta.eth ? toMeta.eth + " (" + toMeta.greg + ")" : toMeta.greg) : "";
                if (fromLabel && toLabel) {
                    $scope.formattedDateRangeDisplay = fromLabel + "  →  " + toLabel;
                } else if (fromLabel) {
                    $scope.formattedDateRangeDisplay = "From " + fromLabel;
                } else if (toLabel) {
                    $scope.formattedDateRangeDisplay = "Until " + toLabel;
                } else {
                    $scope.formattedDateRangeDisplay = "";
                }

                if ($scope.formattedFromTime && $scope.formattedToTime) {
                    $scope.formattedTimeRangeDisplay = $scope.formattedFromTime + " → " + $scope.formattedToTime;
                } else if ($scope.formattedFromTime) {
                    $scope.formattedTimeRangeDisplay = "From " + $scope.formattedFromTime;
                } else if ($scope.formattedToTime) {
                    $scope.formattedTimeRangeDisplay = "Until " + $scope.formattedToTime;
                } else {
                    $scope.formattedTimeRangeDisplay = "";
                }
            };

            var extractDomDateTimes = function (rawText) {
                var timestamps = [];
                if (!rawText) {
                    return timestamps;
                }
                var monthMap = {
                    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
                    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
                };
                var parseTimePart = function (timeStr) {
                    if (!timeStr) return null;
                    var mins = DateUtil.parseTimeMinutes(timeStr);
                    return mins === null ? null : { h: Math.floor(mins / 60), m: mins % 60 };
                };

                // Match "26 Nov 2026 10:03 pm" or "26-Nov-2026"
                var reNamedMonth = /\b(\d{1,2})[\s-]+([A-Za-z]{3})[\s-]+(\d{4})(?:[\s,]+(\d{1,2}:\d{2}(?:\s*[ap]m)?))?/gi;
                var match;
                while ((match = reNamedMonth.exec(rawText)) !== null) {
                    var mon = monthMap[match[2].toLowerCase()];
                    if (mon !== undefined) {
                        var t = parseTimePart(match[4]);
                        var d = new Date(parseInt(match[3], 10), mon, parseInt(match[1], 10), t ? t.h : 12, t ? t.m : 0, 0, 0);
                        if (!isNaN(d.getTime())) timestamps.push(d.getTime());
                    }
                }

                // Match "YYYY-MM-DD" with optional time
                var reIso = /\b(\d{4})-(\d{2})-(\d{2})(?:[T\s]+(\d{1,2}:\d{2}))?/g;
                while ((match = reIso.exec(rawText)) !== null) {
                    var tIso = parseTimePart(match[4]);
                    var dIso = new Date(parseInt(match[1], 10), parseInt(match[2], 10) - 1, parseInt(match[3], 10), tIso ? tIso.h : 12, tIso ? tIso.m : 0, 0, 0);
                    if (!isNaN(dIso.getTime())) timestamps.push(dIso.getTime());
                }

                // Match "DD/MM/YYYY" (try Gregorian; if Ethiopian year ~19xx-202x and ethToGreg differs, check Ethiopian too)
                var reSlash = /\b(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\s,]+(\d{1,2}:\d{2}(?:\s*[ap]m)?))?/gi;
                while ((match = reSlash.exec(rawText)) !== null) {
                    var p1 = parseInt(match[1], 10);
                    var p2 = parseInt(match[2], 10);
                    var yr = parseInt(match[3], 10);
                    var tSlash = parseTimePart(match[4]);
                    if (p2 >= 1 && p2 <= 12 && p1 >= 1 && p1 <= 31) {
                        var dSlash = new Date(yr, p2 - 1, p1, tSlash ? tSlash.h : 12, tSlash ? tSlash.m : 0, 0, 0);
                        if (!isNaN(dSlash.getTime())) timestamps.push(dSlash.getTime());
                    }
                    if (ethiopianGregorianService && typeof ethiopianGregorianService.ethToGreg === 'function' && yr >= 1900 && yr <= 2030) {
                        var gStr = ethiopianGregorianService.ethToGreg(p1 + "/" + p2 + "/" + yr);
                        if (gStr) {
                            var gd = moment(gStr, "MM/DD/YYYY").toDate();
                            if (!isNaN(gd.getTime())) {
                                gd.setHours(tSlash ? tSlash.h : 12, tSlash ? tSlash.m : 0, 0, 0);
                                timestamps.push(gd.getTime());
                            }
                        }
                    }
                }

                // If only time range is active and no full dates matched, extract standalone time tokens
                if (!timestamps.length && !$scope.searchFilter.fromDate && !$scope.searchFilter.toDate) {
                    var reTimeOnly = /\b(\d{1,2}:\d{2}\s*[ap]m)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/gi;
                    while ((match = reTimeOnly.exec(rawText)) !== null) {
                        var mins = DateUtil.parseTimeMinutes(match[0]);
                        if (mins !== null) {
                            var td = new Date(2000, 0, 1, Math.floor(mins / 60), mins % 60, 0, 0);
                            timestamps.push(td.getTime());
                        }
                    }
                }
                return timestamps;
            };

            $scope.applyVisitSearch = function () {
                if (!$scope.visitTabConfig || !$scope.visitTabConfig.currentTab || !$scope.visitTabConfig.currentTab.sections) {
                    return;
                }
                var sections = $scope.visitTabConfig.currentTab.sections;
                updateFormattedRangeLabels();

                if (!$scope.isFilterActive()) {
                    sections.forEach(function (s) {
                        s._visible = true;
                    });
                    $scope.visibleSectionsCount = sections.length;
                    return;
                }

                var textQuery = ($scope.searchFilter.query || "").trim().toLowerCase();
                var hasRange = DateUtil.hasDateTimeRange($scope.searchFilter);
                var visibleCount = 0;

                sections.forEach(function (section, index) {
                    var matchesText = true;
                    var matchesRange = true;

                    var wrapperEl = document.getElementById('visit-section-wrapper-' + index);
                    var rawText = wrapperEl ? (wrapperEl.textContent || "") : "";
                    if (rawText.trim()) {
                        section._cachedText = rawText.toLowerCase();
                    }
                    var domText = section._cachedText || (rawText || "").toLowerCase();

                    var obsTimestampNodes = wrapperEl ? wrapperEl.querySelectorAll('[data-obs-timestamp]') : null;
                    var hasObsNodes = !!(obsTimestampNodes && obsTimestampNodes.length > 0);

                    if (hasRange) {
                        if (hasObsNodes) {
                            matchesRange = false;
                            for (var i = 0; i < obsTimestampNodes.length; i++) {
                                var tsAttr = obsTimestampNodes[i].getAttribute('data-obs-timestamp');
                                if (DateUtil.isTimestampInRange(tsAttr, $scope.searchFilter)) {
                                    matchesRange = true;
                                    break;
                                }
                            }
                        } else if (section.type === 'patientInformation') {
                            matchesRange = $scope.visitSummary && $scope.visitSummary.startDateTime
                                ? DateUtil.isTimestampInRange($scope.visitSummary.startDateTime, $scope.searchFilter)
                                : true;
                        } else {
                            var domTimestamps = extractDomDateTimes(rawText);
                            if (domTimestamps.length > 0) {
                                matchesRange = domTimestamps.some(function (ts) {
                                    return DateUtil.isTimestampInRange(ts, $scope.searchFilter);
                                });
                            } else {
                                matchesRange = false;
                            }
                        }
                    }

                    if (textQuery) {
                        var title = (section.title || (section.config && section.config.title) || "").toLowerCase();
                        var transTitle = ($filter('titleTranslate')(section) || "").toLowerCase();
                        var transKey = (section.translationKey || "").toLowerCase();
                        var type = (section.type || "").toLowerCase();
                        var cnsMatch = false;
                        if (section.config && section.config.conceptNames) {
                            var cns = Array.isArray(section.config.conceptNames) ? section.config.conceptNames : [section.config.conceptNames];
                            cnsMatch = cns.some(function (c) { return String(c).toLowerCase().indexOf(textQuery) !== -1; });
                        }
                        var providerMatch = ($scope.providerNames && $scope.providerNames.toLowerCase().indexOf(textQuery) !== -1);

                        var effectiveDomText = domText;
                        if (hasRange && hasObsNodes) {
                            var matchedObsText = [];
                            for (var j = 0; j < obsTimestampNodes.length; j++) {
                                var nodeTs = obsTimestampNodes[j].getAttribute('data-obs-timestamp');
                                if (DateUtil.isTimestampInRange(nodeTs, $scope.searchFilter)) {
                                    matchedObsText.push((obsTimestampNodes[j].textContent || "").toLowerCase());
                                }
                            }
                            effectiveDomText = matchedObsText.join(" ");
                        }
                        var domMatch = effectiveDomText.indexOf(textQuery) !== -1;

                        matchesText = (title.indexOf(textQuery) !== -1) ||
                                      (transTitle.indexOf(textQuery) !== -1) ||
                                      (transKey.indexOf(textQuery) !== -1) ||
                                      (type.indexOf(textQuery) !== -1) ||
                                      cnsMatch ||
                                      providerMatch ||
                                      domMatch;
                    }

                    var isMatched = matchesText && matchesRange;
                    section._visible = isMatched;
                    if (isMatched) {
                        visibleCount++;
                    }
                });

                $scope.visibleSectionsCount = visibleCount;
            };

            $scope.$on("event:observationsLoaded", function () {
                $timeout(function () {
                    $scope.applyVisitSearch();
                }, 0);
            });

            $scope.$watch('searchFilter', function () {
                $scope.applyVisitSearch();
            }, true);

            // --- Physician-Understandable A4 Print (Sorted by Observation Group & Concept: Recent -> Old) ---
            var getObsTimestamp = function (obs) {
                if (!obs) return 0;
                var ts = obs.observationDateTime || obs.encounterDateTime || obs.date;
                var ms = DateUtil.toTimestampMs(ts);
                return ms !== null ? ms : 0;
            };

            var getLatestTreeTimestamp = function (obs) {
                var maxTs = getObsTimestamp(obs);
                if (obs && obs.groupMembers && obs.groupMembers.length > 0) {
                    obs.groupMembers.forEach(function (m) {
                        var childTs = getLatestTreeTimestamp(m);
                        if (childTs > maxTs) maxTs = childTs;
                    });
                }
                return maxTs;
            };

            var getObsLabel = function (obs) {
                if (!obs || !obs.concept) return "";
                return obs.concept.shortName || obs.concept.name || "";
            };

            var getObsClinician = function (obs) {
                if (!obs) return "";
                if (obs.providers && obs.providers.length > 0 && obs.providers[0].name) {
                    return obs.providers[0].name;
                }
                return obs.creatorName || "";
            };

            var formatObsDisplayValue = function (obs) {
                if (!obs) return "";
                var val = "";
                if (typeof obs.isObsGroupFormatted === 'function' && obs.isObsGroupFormatted() && typeof obs.groupObs === 'function') {
                    val = obs.groupObs();
                } else if (typeof obs.getDisplayValue === 'function') {
                    val = obs.getDisplayValue();
                } else if (obs.value !== undefined && obs.value !== null) {
                    val = obs.value.shortName || obs.value.name || obs.value;
                }
                if (val === "OBS_BOOLEAN_YES_KEY" || val === "OBS_BOOLEAN_NO_KEY") {
                    val = $translate.instant(val);
                } else if (val !== null && val !== undefined && val !== "") {
                    var translated = $filter('titleTranslate')(val);
                    if (translated !== undefined && translated !== null && translated !== "") {
                        val = translated;
                    }
                }
                return (val === null || val === undefined) ? "" : String(val);
            };

            var obsMatchesTextQuery = function (obs, query) {
                if (!query) return true;
                var parts = [
                    getObsLabel(obs),
                    formatObsDisplayValue(obs),
                    obs.comment || "",
                    (obs.getChiefComplaintCodedComment ? obs.getChiefComplaintCodedComment() : "") || "",
                    getObsClinician(obs)
                ];
                return parts.join(" ").toLowerCase().indexOf(query) !== -1;
            };

            var filterObsNode = function (obs, hasRange, query) {
                if (!obs) return null;
                var hasMembers = obs.groupMembers && obs.groupMembers.length > 0;
                if (!hasMembers) {
                    var tsOk = !hasRange || DateUtil.isTimestampInRange(obs.observationDateTime || obs.encounterDateTime, $scope.searchFilter);
                    var qOk = !query || obsMatchesTextQuery(obs, query);
                    return (tsOk && qOk) ? obs : null;
                }
                var groupLabelMatches = query && (getObsLabel(obs).toLowerCase().indexOf(query) !== -1 || getObsClinician(obs).toLowerCase().indexOf(query) !== -1);
                var effectiveQuery = groupLabelMatches ? "" : query;
                var filteredMembers = [];
                obs.groupMembers.forEach(function (member) {
                    var kept = filterObsNode(member, hasRange, effectiveQuery);
                    if (kept) filteredMembers.push(kept);
                });
                if (filteredMembers.length === 0) {
                    return null;
                }
                var clone = angular.copy(obs);
                clone.groupMembers = filteredMembers;
                return clone;
            };

            var sortObsNodesRecentToOld = function (nodes) {
                if (!nodes || !nodes.length) return [];
                var indexed = nodes.map(function (n, idx) {
                    if (n.groupMembers && n.groupMembers.length > 0) {
                        n.groupMembers = sortObsNodesRecentToOld(n.groupMembers);
                    }
                    return {
                        node: n,
                        ts: getLatestTreeTimestamp(n),
                        weight: (n.conceptSortWeight !== undefined && n.conceptSortWeight !== null) ? n.conceptSortWeight : 999999,
                        idx: idx
                    };
                });
                indexed.sort(function (a, b) {
                    if (b.ts !== a.ts) return b.ts - a.ts;
                    if (a.weight !== b.weight) return a.weight - b.weight;
                    return a.idx - b.idx;
                });
                return indexed.map(function (item) { return item.node; });
            };

            var normalizeGroupTitle = function (title) {
                return String(title || "").replace(/\s+parent\s*$/i, "").trim();
            };

            var flattenObsToRows = function (nodes, level, rows, parentGroupTitle, entryTimestamp) {
                var normGroupTitle = normalizeGroupTitle(parentGroupTitle).toLowerCase();
                nodes.forEach(function (node) {
                    var isGroup = node.groupMembers && node.groupMembers.length > 0 &&
                                  !(typeof node.isObsGroupFormatted === 'function' && node.isObsGroupFormatted()) &&
                                  !(typeof node.isFormElement === 'function' && node.isFormElement());
                    var label = normalizeGroupTitle(getObsLabel(node));
                    var ts = getLatestTreeTimestamp(node);
                    var clinician = getObsClinician(node);

                    if (isGroup) {
                        var normLabel = label.toLowerCase();
                        var isRedundantWrapper = (normLabel === normGroupTitle) ||
                            (normGroupTitle.indexOf(normLabel) === 0 && level === 0);
                        if (!isRedundantWrapper && label) {
                            rows.push({
                                isGroupHeader: true,
                                level: level,
                                label: label,
                                timestamp: ts,
                                formattedTime: (ts && Math.abs(ts - entryTimestamp) >= 60000) ? $filter('bahmniDateTime')(ts) : ""
                            });
                        }
                        flattenObsToRows(node.groupMembers, isRedundantWrapper ? level : level + 1, rows, parentGroupTitle, entryTimestamp);
                    } else {
                        var comment = (node.getChiefComplaintCodedComment ? node.getChiefComplaintCodedComment() : "") || node.comment || "";
                        var leafTs = getObsTimestamp(node) || ts;
                        var timeDiffers = leafTs && entryTimestamp && Math.abs(leafTs - entryTimestamp) >= 60000;
                        rows.push({
                            isGroupHeader: false,
                            level: level,
                            label: label,
                            value: formatObsDisplayValue(node),
                            units: (node.concept && node.concept.units) ? node.concept.units : "",
                            isAbnormal: !!(node.abnormal || node.isAbnormal || node.interpretation === 'ABNORMAL'),
                            comment: comment,
                            timeHint: timeDiffers ? $filter('bahmniTime')(leafTs) : "",
                            clinician: clinician
                        });
                    }
                });
            };

            var packRowsForA4Grid = function (rows) {
                var displayRows = [];
                var pendingLeft = null;
                var flushPending = function () {
                    if (pendingLeft) {
                        displayRows.push({ kind: 'pair', left: pendingLeft, right: null });
                        pendingLeft = null;
                    }
                };
                var isWideRow = function (r) {
                    var valLen = (r.value || "").length + (r.units ? r.units.length + 1 : 0);
                    var lblLen = (r.label || "").length;
                    return valLen > 34 || lblLen > 30 || (r.value || "").indexOf('\n') !== -1 || !!r.comment;
                };

                rows.forEach(function (r) {
                    if (r.isGroupHeader) {
                        flushPending();
                        displayRows.push({ kind: 'subgroup', row: r });
                    } else if (isWideRow(r)) {
                        flushPending();
                        displayRows.push({ kind: 'wide', row: r });
                    } else if (!pendingLeft) {
                        pendingLeft = r;
                    } else {
                        displayRows.push({ kind: 'pair', left: pendingLeft, right: r });
                        pendingLeft = null;
                    }
                });
                flushPending();
                return displayRows;
            };

            var buildSortedObservationGroups = function (mappedObs, formDisplayMap, sectionTitle, hasRange, query) {
                var sectionMatchesQuery = query && sectionTitle && sectionTitle.toLowerCase().indexOf(query) !== -1;
                var effectiveQuery = sectionMatchesQuery ? "" : query;
                var filtered = [];
                mappedObs.forEach(function (obs) {
                    var kept = filterObsNode(obs, hasRange, effectiveQuery);
                    if (kept) filtered.push(kept);
                });

                var groupsByKey = {};
                var groupOrder = [];
                filtered.forEach(function (obs) {
                    var encKey = obs.encounterUuid || String(obs.encounterDateTime || obs.observationDateTime || "visit");
                    var groupTitle;
                    if (obs.formFieldPath) {
                        var rawFormName = obs.formFieldPath.split('.')[0];
                        groupTitle = normalizeGroupTitle(formDisplayMap[rawFormName] || rawFormName);
                    } else if (obs.groupMembers && obs.groupMembers.length > 0) {
                        groupTitle = normalizeGroupTitle(getObsLabel(obs) || sectionTitle || "Observation Group");
                    } else {
                        groupTitle = normalizeGroupTitle(sectionTitle || "Clinical Observations");
                    }

                    var groupKey = groupTitle.toLowerCase();
                    if (!groupsByKey[groupKey]) {
                        groupsByKey[groupKey] = {
                            title: groupTitle,
                            entriesByKey: {},
                            entryOrder: [],
                            latestTimestamp: 0,
                            sortWeight: (obs.conceptSortWeight !== undefined && obs.conceptSortWeight !== null) ? obs.conceptSortWeight : 999999
                        };
                        groupOrder.push(groupsByKey[groupKey]);
                    }
                    var g = groupsByKey[groupKey];
                    var entryKey = encKey;
                    if (!g.entriesByKey[entryKey]) {
                        g.entriesByKey[entryKey] = {
                            nodes: [],
                            clinicians: {},
                            latestTimestamp: 0
                        };
                        g.entryOrder.push(g.entriesByKey[entryKey]);
                    }
                    var entry = g.entriesByKey[entryKey];
                    entry.nodes.push(obs);
                    var nodeTs = getLatestTreeTimestamp(obs);
                    if (nodeTs > entry.latestTimestamp) entry.latestTimestamp = nodeTs;
                    if (nodeTs > g.latestTimestamp) g.latestTimestamp = nodeTs;
                    var clin = getObsClinician(obs);
                    if (clin) entry.clinicians[clin] = true;
                });

                // Sort Observation Groups recent -> old
                groupOrder.sort(function (a, b) {
                    if (b.latestTimestamp !== a.latestTimestamp) return b.latestTimestamp - a.latestTimestamp;
                    if (a.sortWeight !== b.sortWeight) return a.sortWeight - b.sortWeight;
                    return (a.title || "").localeCompare(b.title || "");
                });

                return groupOrder.map(function (g) {
                    // Sort entries within each Observation Group recent -> old
                    g.entryOrder.sort(function (a, b) {
                        return b.latestTimestamp - a.latestTimestamp;
                    });
                    var entries = g.entryOrder.map(function (entry) {
                        var sortedNodes = sortObsNodesRecentToOld(entry.nodes);
                        var rows = [];
                        flattenObsToRows(sortedNodes, 0, rows, g.title, entry.latestTimestamp);
                        return {
                            latestTimestamp: entry.latestTimestamp,
                            formattedDateTime: entry.latestTimestamp ? $filter('bahmniDateTime')(entry.latestTimestamp) : "",
                            clinicians: Object.keys(entry.clinicians).join(", "),
                            displayRows: packRowsForA4Grid(rows)
                        };
                    }).filter(function (e) { return e.displayRows.length > 0; });

                    return {
                        title: g.title,
                        latestTimestamp: g.latestTimestamp,
                        formattedDateTime: g.latestTimestamp ? $filter('bahmniDateTime')(g.latestTimestamp) : "",
                        entryCount: entries.length,
                        entries: entries
                    };
                }).filter(function (g) { return g.entries.length > 0; });
            };

            var sectionHasPrintableContent = function (sec, sectionIndex) {
                var el = document.getElementById('visit-section-wrapper-' + sectionIndex);
                if (!el) return true;
                var txt = (el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
                if (!txt) return false;
                if (sec.type === 'conditionsList' && txt.indexOf('no conditions available') !== -1) return false;
                if ((sec.type === 'treatment' || sec.type === 'prescription') && txt.indexOf('no treatments for this patient') !== -1) return false;
                if (sec.type === 'custom' && (txt.indexOf('no active chart') !== -1 || txt.indexOf('no active record') !== -1 || txt.indexOf('record documented for this visit') !== -1 || txt.indexOf('no certificates issued') !== -1)) {
                    var hasTableRows = el.querySelectorAll('table tbody tr').length > 0;
                    if (!hasTableRows) return false;
                }
                if (sec.type === 'admissionDetails' && txt.indexOf('no admission') !== -1) return false;
                if (sec.type === 'labOrders' && (txt.indexOf('no lab') !== -1 && el.querySelectorAll('table tr').length <= 1)) return false;
                return true;
            };

            $scope.printA4 = function () {
                $scope.applyVisitSearch();
                var currentTab = $scope.visitTabConfig && $scope.visitTabConfig.currentTab ? $scope.visitTabConfig.currentTab : {};
                var printConfig = $scope.visitTabConfig && typeof $scope.visitTabConfig.getPrintConfigForCurrentTab === 'function'
                    ? ($scope.visitTabConfig.getPrintConfigForCurrentTab() || {})
                    : (currentTab.printing || {});
                var sections = currentTab.sections || [];
                var hasRange = DateUtil.hasDateTimeRange($scope.searchFilter);
                var textQuery = ($scope.searchFilter.query || "").trim().toLowerCase();
                var obsSectionTypes = { observation: true, vitals: true, consultationNotes: true, followUp: true };

                var visibleSections = [];
                sections.forEach(function (sec, idx) {
                    if ($scope.isSectionVisible(sec, idx)) {
                        visibleSections.push({ section: sec, index: idx });
                    }
                });

                var hasDiagnosisSection = visibleSections.some(function (item) { return item.section.type === 'diagnosis'; });
                var visibleObsSections = visibleSections
                    .filter(function (item) { return !!obsSectionTypes[item.section.type] && item.section.config; })
                    .map(function (item) { return item.section; });
                var otherSections = visibleSections
                    .filter(function (item) {
                        var s = item.section;
                        return !obsSectionTypes[s.type] && s.type !== 'diagnosis' && s.type !== 'patientInformation' && s.type !== 'patientFiles' && sectionHasPrintableContent(s, item.index);
                    })
                    .map(function (item) { return item.section; });

                var formsPromise = formService.getAllForms().then(function (resp) {
                    var map = {};
                    var locale = $window.localStorage.getItem("NG_TRANSLATE_LANG_KEY") || "en";
                    (resp.data || []).forEach(function (f) {
                        var displayName = f.name;
                        if (f.nameTranslation) {
                            try {
                                var parsed = typeof f.nameTranslation === 'string' ? JSON.parse(f.nameTranslation) : f.nameTranslation;
                                var found = (parsed || []).find(function (t) { return t.locale === locale; });
                                if (found && found.display) displayName = found.display;
                            } catch (e) {}
                        }
                        map[f.name] = displayName;
                    });
                    return map;
                }).catch(function () { return {}; });

                var diagnosesPromise = hasDiagnosisSection
                    ? diagnosisService.getDiagnoses($scope.patientUuid, $scope.visitUuid).then(function (resp) {
                        var mapper = new Bahmni.DiagnosisMapper($rootScope.diagnosisStatus);
                        var mapped = mapper.mapDiagnoses(resp.data || []).filter(function (d) { return !d.voided; });
                        if (hasRange) {
                            mapped = mapped.filter(function (d) {
                                return DateUtil.isTimestampInRange(d.diagnosisDateTime, $scope.searchFilter);
                            });
                        }
                        if (textQuery) {
                            mapped = mapped.filter(function (d) {
                                var txt = [
                                    d.codedAnswer ? d.codedAnswer.name : "",
                                    d.freeTextAnswer || "",
                                    d.order || "",
                                    d.certainty || "",
                                    d.diagnosisStatus || "",
                                    d.comments || ""
                                ].join(" ").toLowerCase();
                                return txt.indexOf(textQuery) !== -1;
                            });
                        }
                        mapped.sort(function (a, b) {
                            var ta = DateUtil.toTimestampMs(a.diagnosisDateTime) || 0;
                            var tb = DateUtil.toTimestampMs(b.diagnosisDateTime) || 0;
                            return tb - ta;
                        });
                        return mapped;
                    }).catch(function () { return []; })
                    : $q.when([]);

                var obsPromises = visibleObsSections.map(function (sec) {
                    return observationsService.fetch(
                        $scope.patient.uuid,
                        sec.config.conceptNames,
                        sec.config.scope,
                        sec.config.numberOfVisits,
                        $scope.visitUuid,
                        sec.config.obsIgnoreList,
                        null
                    ).then(function (resp) {
                        return { section: sec, rawObs: resp.data || [] };
                    }).catch(function () {
                        return { section: sec, rawObs: [] };
                    });
                });

                var brandingPromise = (window.BahmniCertificateHelper && typeof window.BahmniCertificateHelper.loadBranding === 'function')
                    ? window.BahmniCertificateHelper.loadBranding($http)
                    : $q.when({});

                var allPromise = $q.all([formsPromise, diagnosesPromise, $q.all(obsPromises), brandingPromise]).then(function (results) {
                    var formDisplayMap = results[0];
                    var diagnoses = results[1];
                    var obsResults = results[2];
                    var branding = results[3] || {};
                    var conceptsConfig = appService.getAppDescriptor().getConfigValue("conceptSetUI") || {};
                    var observationSections = [];
                    var clinicianSet = {};
                    if ($scope.providerNames) {
                        $scope.providerNames.split(',').forEach(function (p) {
                            if (p.trim()) clinicianSet[p.trim()] = true;
                        });
                    }

                    obsResults.forEach(function (entry) {
                        var sec = entry.section;
                        var secTitle = $filter('titleTranslate')(sec) || sec.title || "Observations";
                        var secCfg = sec.config && sec.config.formType === Bahmni.Common.Constants.forms2Type ? {} : conceptsConfig;
                        var mapped = new Bahmni.Common.Obs.ObservationMapper().map(entry.rawObs, secCfg, false, $translate, conceptGroupFormatService);
                        var groups = buildSortedObservationGroups(mapped, formDisplayMap, secTitle, hasRange, textQuery);
                        if (groups.length > 0) {
                            groups.forEach(function (g) {
                                g.entries.forEach(function (e) {
                                    if (e.clinicians) {
                                        e.clinicians.split(',').forEach(function (c) {
                                            if (c.trim()) clinicianSet[c.trim()] = true;
                                        });
                                    }
                                });
                            });
                            observationSections.push({
                                title: secTitle,
                                groups: groups
                            });
                        }
                    });

                    var addr = ($scope.patient && $scope.patient.address) ? $scope.patient.address : {};
                    var addrParts = [addr.cityVillage, addr.countyDistrict].filter(function (v) { return !!(v && String(v).trim()); });
                    var formattedAddress = addrParts.join(", ");
                    if (addr.address2 && String(addr.address2).trim()) {
                        formattedAddress += (formattedAddress ? " " : "") + "(P.O. " + addr.address2 + ")";
                    }

                    var now = new Date();
                    $scope.a4PrintData = {
                        hospitalName: branding.name || printConfig.title || ($scope.certificateHeader && $scope.certificateHeader.name) || "Hospital Clinical Summary",
                        hospitalAddress: branding.address || ($scope.certificateHeader && $scope.certificateHeader.address) || "",
                        logo: branding.logo || printConfig.logo || "/bahmni/images/bahmniLogo.png",
                        documentTitle: (printConfig.header ? printConfig.header + " — " : "") + "Clinical Summary",
                        printedAt: $filter('bahmniDateTime')(now),
                        tabTitle: $filter('titleTranslate')(currentTab) || currentTab.title || "Visit",
                        patientAddress: formattedAddress || "—",
                        visitType: $scope.visitSummary ? $scope.visitSummary.visitType : "",
                        visitStart: ($scope.visitSummary && $scope.visitSummary.startDateTime) ? $filter('bahmniDateTime')($scope.visitSummary.startDateTime) : "",
                        visitStop: ($scope.visitSummary && $scope.visitSummary.stopDateTime) ? $filter('bahmniDateTime')($scope.visitSummary.stopDateTime) : "Active",
                        clinicians: Object.keys(clinicianSet).join(", "),
                        isFiltered: $scope.isFilterActive(),
                        dateRangeLabel: $scope.formattedDateRangeDisplay,
                        timeRangeLabel: $scope.formattedTimeRangeDisplay,
                        textQuery: ($scope.searchFilter.query || "").trim(),
                        diagnoses: diagnoses,
                        observationSections: observationSections,
                        otherSections: otherSections
                    };

                    printer.printFromScope("common/views/visitA4Print.html", $scope);
                });

                spinner.forPromise(allPromise);
            };

            var init = function () {
                $scope.visitTabConfig.setVisitUuidsAndPatientUuidToTheSections([$scope.visitUuid], $scope.patientUuid);
                var tabToOpen = getTab();
                $scope.visitTabConfig.switchTab(tabToOpen);
                printOnPrint();
                $scope.showProviderInfo ? getCertificateHeader() : null;
                $scope.clearVisitSearch();
            };
            init();
        }]);
