'use strict';
angular.module('bahmni.common.displaycontrol.pivottable').directive('pivotTable', ['$rootScope', '$filter', '$stateParams', 'spinner', 'pivotTableService', 'appService', 'conceptSetUiConfigService', '$interval',
    function ($rootScope, $filter, $stateParams, spinner, pivotTableService, appService, conceptSetUiConfigService, $interval) {
        return {
            scope: {
                patientUuid: "=",
                diseaseName: "=",
                displayName: "=",
                config: "=",
                visitUuid: "=",
                status: "=?"
            },
            link: function (scope, element) {
                var tablescroll;
                if (!scope.config) {
                    return;
                }

                scope.groupBy = scope.config.groupBy || "visits";
                scope.heading = scope.config.rowHeading || scope.groupBy;
                scope.groupByEncounters = scope.groupBy === "encounters";
                scope.groupByVisits = scope.groupBy === "visits";

                scope.getOnlyDate = function (startdate) {
                    return Bahmni.Common.Util.DateUtil.formatDateWithoutTime(startdate);
                };

                scope.getEthiopianDate = function (startdate) {
                    if (!startdate) {
                        return "";
                    }
                    var full = $filter('bahmniDate')(startdate);
                    if (typeof full === 'string') {
                        var match = full.match(/\(([^)]+)\)/);
                        return match ? match[0] : "";
                    }
                    return "";
                };

                scope.getOnlyTime = function (startDate) {
                    return Bahmni.Common.Util.DateUtil.formatTime(startDate);
                };

                scope.isLonger = function (value) {
                    return value ? value.length > 13 : false;
                };

                scope.getColumnValue = function (value, conceptName) {
                    if (conceptName && conceptSetUiConfigService.getConfig()[conceptName] && conceptSetUiConfigService.getConfig()[conceptName].displayMonthAndYear == true) {
                        return Bahmni.Common.Util.DateUtil.getDateInMonthsAndYears(value);
                    }
                    var strVal = (value !== null && value !== undefined) ? String(value).trim() : '';
                    if (/^-?\d+(\.\d+)?$/.test(strVal)) {
                        return Number.parseFloat(strVal);
                    }
                    return scope.isLonger(strVal) ? strVal.substring(0, 10) + "..." : value;
                };

                scope.scrollLeft = function () {
                    element.find('table.pivot-table tbody').animate({
                        scrollLeft: 0});
                    return false;
                };
                scope.scrollRight = function () {
                    element.find('table.pivot-table tbody').animate({
                        scrollLeft: tablescroll});
                    return false;
                };

                var programConfig = appService.getAppDescriptor().getConfigValue("program") || {};

                var startDate = null, endDate = null;
                if (programConfig.showDetailsWithinDateRange) {
                    startDate = $stateParams.dateEnrolled;
                    endDate = $stateParams.dateCompleted;
                }

                var checkIfPivotTableLoaded = $interval(function () {
                    var tbodyEl = element.find('table.pivot-table tbody');
                    if (tbodyEl.find('tr').length > 11) {
                        tbodyEl.animate({
                            scrollLeft: '20000px' }, 500);
                        tablescroll = tbodyEl.scrollLeft();
                        clearInterval(checkIfPivotTableLoaded);
                    }
                    else if (tbodyEl.find('tr').length < 12) {
                        element.find('.btn-scroll-right, .btn-scroll-left').attr("disabled", true);
                        clearInterval(checkIfPivotTableLoaded);
                    }
                }, 1000, 2);

                var pivotDataPromise = pivotTableService.getPivotTableFor(scope.patientUuid, scope.config, scope.visitUuid, startDate, endDate);
                spinner.forPromise(pivotDataPromise, element);
                pivotDataPromise.then(function (response) {
                    var concepts = _.map(response.data.conceptDetails, function (conceptDetail) {
                        return {
                            name: conceptDetail.fullName,
                            shortName: conceptDetail.name,
                            lowNormal: conceptDetail.lowNormal,
                            hiNormal: conceptDetail.hiNormal,
                            units: conceptDetail.units
                        };
                    });
                    // Include any keys present in tabularData that were omitted from conceptDetails (e.g. nested concept sets)
                    var existingKeys = {};
                    concepts.forEach(function (c) {
                        if (c.shortName) existingKeys[c.shortName] = true;
                        if (c.name) existingKeys[c.name] = true;
                    });
                    _.forEach(response.data.tabularData || {}, function (rowMap) {
                        _.forEach(rowMap || {}, function (val, key) {
                            if (val && typeof val.value === 'string') {
                                var vStr = val.value.trim();
                                if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?$/.test(vStr)) {
                                    val.value = $filter('bahmniDateTime')(vStr);
                                } else if (/^\d{4}-\d{2}-\d{2}$/.test(vStr)) {
                                    val.value = $filter('bahmniDate')(vStr);
                                }
                            }
                            if (!existingKeys[key]) {
                                existingKeys[key] = true;
                                concepts.push({
                                    name: key,
                                    shortName: key
                                });
                            }
                        });
                    });
                    var orderList = scope.config.conceptOrder || scope.config.obsConcepts;
                    if (orderList && orderList.length > 0) {
                        var getOrderIdx = function (c) {
                            var idx = orderList.indexOf(c.name);
                            if (idx === -1 && c.shortName) {
                                idx = orderList.indexOf(c.shortName);
                            }
                            return idx === -1 ? 999999 : idx;
                        };
                        concepts = concepts.map(function (c, i) { return { c: c, idx: getOrderIdx(c), orig: i }; })
                            .sort(function (a, b) { return a.idx !== b.idx ? (a.idx - b.idx) : (a.orig - b.orig); })
                            .map(function (x) { return x.c; });
                    }
                    var tabluarDataInAscOrderByDate = _(response.data.tabularData).toPairs().sortBy(0).fromPairs().value();
                    scope.result = {concepts: concepts, tabularData: tabluarDataInAscOrderByDate};
                    scope.hasData = !_.isEmpty(scope.result.tabularData);
                    scope.status = scope.status || {};
                    scope.status.data = scope.hasData;
                });
                scope.showOnPrint = !$rootScope.isBeingPrinted;
            },

            templateUrl: '../common/displaycontrols/pivottable/views/pivotTable.html'
        };
    }]);
