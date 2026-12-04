(function () {
    'use strict';

    angular.module('bahmni.clinical')
        .factory('admissionDepositGuardInterceptor', ['$q', '$rootScope', function ($q, $rootScope) {
            return {
                request: function (config) {
                    if ($rootScope.admissionDepositExhausted && config && config.method === 'POST' && config.url) {
                        var isOrderWrite = config.url.indexOf('/openmrs/ws/rest/v1/order') !== -1;
                        var isEncounterWrite = config.url.indexOf('/bahmnicore/bahmniencounter') !== -1;
                        var hasLockedPayload = false;
                        if (isEncounterWrite && config.data) {
                            var d = config.data;
                            if ((d.orders && d.orders.length > 0) ||
                                (d.drugOrders && d.drugOrders.length > 0)) {
                                hasLockedPayload = true;
                            }
                            if (!hasLockedPayload && d.observations && d.observations.length > 0) {
                                hasLockedPayload = _.some(d.observations, function (obs) {
                                    var cname = ((obs.concept && obs.concept.name) || '').toLowerCase();
                                    return cname.indexOf('vital') !== -1 ||
                                        cname.indexOf('temperature') !== -1 ||
                                        cname.indexOf('pulse') !== -1 ||
                                        cname.indexOf('blood pressure') !== -1 ||
                                        cname.indexOf('respiratory') !== -1 ||
                                        cname.indexOf('spo2') !== -1;
                                });
                            }
                        }
                        if (isOrderWrite || hasLockedPayload) {
                            return $q.reject({
                                status: 403,
                                data: {
                                    error: {
                                        message: 'ADMISSION_DEPOSIT_EXHAUSTED: Deposit balance is 0 or negative. Top up admission deposit in Odoo before saving Orders, Medications, Procedures, or Vital Signs.'
                                    }
                                }
                            });
                        }
                    }
                    return config;
                }
            };
        }])
        .config(['$httpProvider', function ($httpProvider) {
            $httpProvider.interceptors.push('admissionDepositGuardInterceptor');
        }])
        .run(['$rootScope', '$http', '$location', function ($rootScope, $http, $location) {
            var bannerId = 'bahmni-admission-exhausted-global-banner';
            var lastCheckedPatientUuid = null;

            function renderGlobalLockBanner(info) {
                var existing = document.getElementById(bannerId);
                var isExh = !!(info && info.is_exhausted);
                if ($rootScope.admissionDepositExhausted !== isExh) {
                    $rootScope.admissionDepositExhausted = isExh;
                }
                if (!isExh) {
                    document.body.classList.remove('admission-deposit-exhausted');
                    if (existing) {
                        existing.remove();
                    }
                    return;
                }
                document.body.classList.add('admission-deposit-exhausted');
                if (!existing) {
                    existing = document.createElement('div');
                    existing.id = bannerId;
                    existing.style.cssText = 'position:sticky;top:0;z-index:9999;background:#c0392b;color:#fff;padding:10px 18px;font-weight:700;font-size:13px;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,0.25);';
                    document.body.prepend(existing);
                }
                existing.textContent = 'ADMISSION DEPOSIT EXHAUSTED (Remaining: ' +
                    Number(info.remaining_deposit || 0).toFixed(2) +
                    ') — New Orders, Medications, Procedures, and Vital Signs are LOCKED until deposit top-up is posted in Odoo.';
            }

            function checkCurrentVisitBalance() {
                var path = $location.path() || '';
                var match = path.match(/\/patient\/([^\/]+)/);
                var patientUuid = match ? match[1] : null;
                var uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
                if (!patientUuid || !uuidRe.test(patientUuid)) {
                    lastCheckedPatientUuid = null;
                    renderGlobalLockBanner(null);
                    return;
                }
                if (lastCheckedPatientUuid === patientUuid) {
                    return;
                }
                lastCheckedPatientUuid = patientUuid;
                $http.get('/openmrs/ws/rest/v1/visit', {
                    params: { patient: patientUuid, includeInactive: false, v: 'custom:(uuid)' },
                    headers: { 'Disable-Error-Interceptor': 'true' }
                }).then(function (resp) {
                    var results = (resp.data && resp.data.results) || [];
                    if (!results.length) {
                        renderGlobalLockBanner(null);
                        return;
                    }
                    var visitUuid = results[0].uuid;
                    $rootScope.activeAdmissionVisitUuid = visitUuid;
                    return $http.get('/billing-bridge/api/admission-balance/' + encodeURIComponent(visitUuid), {
                        headers: { 'Disable-Error-Interceptor': 'true' }
                    });
                }).then(function (balResp) {
                    if (balResp && balResp.data) {
                        $rootScope.admissionDepositInfo = balResp.data;
                        renderGlobalLockBanner(balResp.data);
                    }
                }).catch(function () {
                    // Fail open if billing bridge is unreachable
                });
            }

            $rootScope.$on('$stateChangeSuccess', function () {
                setTimeout(checkCurrentVisitBalance, 50);
            });
        }]);
})();
