'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsDaguApiController', ['$scope', '$http', 'eaptsConfigService', function ($scope, $http, eaptsConfigService) {
        $scope.loading = false;
        $scope.statusMessage = '';
        $scope.tokenStatus = 'pending';
        $scope.itemCount = null;
        $scope.daguConfig = { apiUrl: '', jwtSecret: '' };
        $scope.showSecret = false;
        $scope.savingConfig = false;
        $scope.configAlert = null;

        $scope.quickEndpoints = [
            { name: 'DuItems (Drug Catalog)', url: '/dagu/du-items', icon: 'fa-flask' },
            { name: 'Dispensing Units', url: '/eapts/institutions', icon: 'fa-hospital-o' },
            { name: 'Dagu Menu', url: '/dagu/menu', icon: 'fa-bars' }
        ];

        $scope.endpoints = [
            { name: 'DuItems (Drug Catalog)', url: '/dagu/du-items' },
            { name: 'Dispensing Units (Institutions)', url: '/eapts/institutions' },
            { name: 'Dagu Menu', url: '/dagu/menu' },
            { name: 'EMR-eAPTs Saved Config & Mappings', url: '/eapts/config-state' },
            { name: 'Dagu Connection Test', url: '/dagu/test-connection' },
            { name: 'Dagu Regions (Legacy)', url: '/dagu/regions' },
            { name: 'Dagu Zones (Legacy)', url: '/dagu/zones' }
        ];
        $scope.selectedEndpoint = '/dagu/du-items';
        $scope.apiResponse = null;
        $scope.apiLoading = false;
        $scope.viewMode = 'table';
        $scope.copiedJson = false;

        var extractHostFromUrl = function (url) {
            if (!url) return '192.168.10.90';
            var m = url.match(/^https?:\/\/([^/:]+)/i);
            if (m && m[1] && m[1] !== 'host.docker.internal') return m[1];
            return '192.168.10.90';
        };

        $scope.applyPreset = function (mode) {
            if (mode === 'iis') {
                var host = extractHostFromUrl($scope.daguConfig.apiUrl);
                $scope.daguConfig.apiUrl = 'http://' + host + '/api';
            } else if (mode === 'local') {
                $scope.daguConfig.apiUrl = 'http://host.docker.internal:5133';
            }
            $scope.configAlert = null;
        };

        $scope.resetDefaultSecret = function () {
            $scope.daguConfig.jwtSecret = 'CodeForaEPTsCodeForaEPTsCodeForaEPTs';
        };

        var loadConfig = function () {
            eaptsConfigService.getDaguConfig().then(function (response) {
                if (response && response.data) {
                    $scope.daguConfig = response.data;
                }
            });
        };

        var testConnection = function () {
            $scope.tokenStatus = 'pending';
            $scope.statusMessage = 'Checking Dagu API...';
            $http.get('/dagu/test-connection').then(function (resp) {
                var data = resp.data;
                if (data && data.success) {
                    $scope.tokenStatus = 'ok';
                    $scope.itemCount = data.itemCount || 0;
                    $scope.statusMessage = 'Connected to Dagu API (' + $scope.itemCount + ' items available)';
                } else {
                    $scope.tokenStatus = 'error';
                    $scope.itemCount = null;
                    $scope.statusMessage = 'Connection failed: ' + (data && data.error ? data.error : 'Unknown error');
                }
            }).catch(function (err) {
                $scope.tokenStatus = 'error';
                $scope.itemCount = null;
                $scope.statusMessage = 'Connection failed: ' + (err.statusText || 'Network error');
            });
        };

        $scope.testConnection = function () {
            testConnection();
        };

        $scope.saveConfig = function () {
            var url = ($scope.daguConfig.apiUrl || '').trim().replace(/\/+$/, '');
            var secret = ($scope.daguConfig.jwtSecret || '').trim();
            if (!url) {
                $scope.configAlert = { success: false, message: 'Please enter a valid Dagu API URL (e.g. http://192.168.10.90/api).' };
                return;
            }
            $scope.daguConfig.apiUrl = url;
            $scope.savingConfig = true;
            $scope.configAlert = null;

            $http.post('/dagu/config', { apiUrl: url, jwtSecret: secret || undefined }).then(function (resp) {
                $scope.savingConfig = false;
                var data = resp.data;
                if (data && data.success) {
                    $scope.configAlert = { success: true, message: 'Settings saved. Testing Dagu API connection...' };
                    testConnection();
                } else {
                    $scope.configAlert = { success: false, message: (data && data.error) || 'Failed to save configuration.' };
                }
            }).catch(function (err) {
                $scope.savingConfig = false;
                $scope.configAlert = { success: false, message: (err.statusText || 'Failed to save configuration.') };
            });
        };

        $scope.runQuickEndpoint = function (url) {
            $scope.selectedEndpoint = url;
            $scope.testEndpoint();
        };

        var buildSummaryColumns = function (rows) {
            if (!Array.isArray(rows) || rows.length === 0 || typeof rows[0] !== 'object') return [];
            var preferred = ['name', 'genericName', 'productName', 'dosage', 'unit', 'strength', 'title', 'code', 'rowguid', 'id'];
            var keys = Object.keys(rows[0]);
            var cols = [];
            preferred.forEach(function (k) {
                if (keys.indexOf(k) !== -1 && cols.length < 5) cols.push(k);
            });
            keys.forEach(function (k) {
                if (cols.indexOf(k) === -1 && cols.length < 5 && typeof rows[0][k] !== 'object') cols.push(k);
            });
            return cols;
        };

        $scope.testEndpoint = function () {
            if (!$scope.selectedEndpoint) return;
            $scope.apiResponse = null;
            $scope.apiLoading = true;
            $scope.copiedJson = false;
            var started = Date.now();

            $http.get($scope.selectedEndpoint).then(function (resp) {
                var elapsed = Date.now() - started;
                var data = resp.data;
                if (data && data.success === false) {
                    var errMsg = data.error || data.message || ('HTTP ' + (data.statusCode || 'Error'));
                    if (typeof errMsg === 'object') errMsg = JSON.stringify(errMsg);
                    $scope.apiResponse = { success: false, error: errMsg, raw: data, elapsedMs: elapsed };
                } else {
                    var payload = (data && data.success === true && data.data !== undefined) ? data.data : data;
                    var isArray = Array.isArray(payload);
                    var cols = isArray ? buildSummaryColumns(payload) : [];
                    $scope.apiResponse = {
                        success: true,
                        data: payload,
                        isArray: isArray,
                        columns: cols,
                        previewRows: isArray ? payload.slice(0, 50) : [],
                        totalCount: isArray ? payload.length : null,
                        raw: data,
                        elapsedMs: elapsed
                    };
                    $scope.viewMode = (isArray && cols.length > 0) ? 'table' : 'json';
                }
                $scope.apiLoading = false;
            }).catch(function (err) {
                var elapsed = Date.now() - started;
                var msg = 'Request failed';
                if (err.data) {
                    var d = err.data;
                    if (typeof d === 'string') msg = d;
                    else if (d.error) msg = typeof d.error === 'object' ? JSON.stringify(d.error) : d.error;
                    else if (d.message) msg = d.message;
                    else msg = JSON.stringify(d);
                } else if (err.statusText) {
                    msg = err.statusText;
                }
                $scope.apiResponse = { success: false, error: msg, raw: err.data, elapsedMs: elapsed };
                $scope.apiLoading = false;
            });
        };

        $scope.copyJson = function () {
            if (!$scope.apiResponse) return;
            var text = JSON.stringify($scope.apiResponse.data || $scope.apiResponse.raw, null, 2);
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(function () {
                    $scope.$apply(function () { $scope.copiedJson = true; });
                });
            }
        };

        loadConfig();
        testConnection();
    }]);
