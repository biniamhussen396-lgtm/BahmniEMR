'use strict';

angular.module('admin')
    .controller('DaguManagerController', ['$scope', '$http', '$timeout',
        function ($scope, $http, $timeout) {
            var API_BASE = '/backup-api';

            $scope.loading = false;
            $scope.working = false;
            $scope.showConfig = false;
            $scope.connected = false;
            $scope.savedBanner = '';
            $scope.errorBanner = '';

            $scope.config = {};
            $scope.configForm = {};
            $scope.institutions = [];
            $scope.inventories = [];
            $scope.missingSoh = [];

            function showSaved(msg) {
                $scope.savedBanner = msg;
                $timeout(function () { $scope.savedBanner = ''; }, 6000);
            }

            function showError(msg) {
                $scope.errorBanner = msg;
                $timeout(function () { $scope.errorBanner = ''; }, 8000);
            }

            function applyOverview(data) {
                var d = (data && data.result) ? data.result : (data || {});
                $scope.config = d.config || {};
                $scope.configForm = {
                    auto_detect_host: $scope.config.auto_detect_host !== false,
                    host: $scope.config.host || '192.168.10.90',
                    ssh_port: $scope.config.ssh_port || 22,
                    ssh_user: $scope.config.ssh_user || 'User',
                    ssh_password: '',
                    pg_host: $scope.config.pg_host || 'localhost',
                    pg_port: $scope.config.pg_port || 5432,
                    pg_db: $scope.config.pg_db || 'eapts_dev',
                    pg_user: $scope.config.pg_user || 'postgres',
                    pg_password: '',
                    psql_path: $scope.config.psql_path || 'C:\\Program Files\\PostgreSQL\\11\\bin\\psql.exe'
                };
                $scope.connected = !!d.connected;
                $scope.institutions = d.institutions || [];
                $scope.inventories = d.inventories || [];
                $scope.missingSoh = d.missingSoh || [];
                if (d.error) {
                    showError('Remote DAGU connection error: ' + d.error);
                }
            }

            $scope.stuckCount = function () {
                return $scope.inventories.filter(function (i) { return i.isStuck; }).length;
            };

            $scope.loadOverview = function () {
                $scope.loading = true;
                $scope.errorBanner = '';
                $http.get(API_BASE + '/dagu/overview?t=' + Date.now()).then(function (res) {
                    $scope.loading = false;
                    applyOverview(res.data);
                }, function (err) {
                    $scope.loading = false;
                    showError('Failed to load DAGU overview: ' + ((err.data && err.data.error) || err.statusText || 'Server error'));
                });
            };

            $scope.saveConfig = function () {
                $scope.working = true;
                $http.post(API_BASE + '/dagu/config', $scope.configForm).then(function () {
                    $scope.working = false;
                    $scope.showConfig = false;
                    showSaved('DAGU connection settings saved. Testing connection...');
                    $scope.loadOverview();
                }, function (err) {
                    $scope.working = false;
                    showError('Failed to save settings: ' + ((err.data && err.data.error) || err.statusText || 'Server error'));
                });
            };

            $scope.fixInventory = function (inv) {
                if (!confirm('Mark inventory ' + inv.referenceNumber + ' (' + inv.institutionName + ') as Completed and unfreeze the unit?')) {
                    return;
                }
                $scope.working = true;
                $http.post(API_BASE + '/dagu/fix-inventory', {
                    inventory_id: inv.id,
                    institution_id: inv.institutionId
                }).then(function (res) {
                    $scope.working = false;
                    applyOverview(res.data);
                    showSaved('Inventory ' + inv.referenceNumber + ' marked Completed and ' + inv.institutionName + ' unfrozen.');
                }, function (err) {
                    $scope.working = false;
                    showError('Failed to fix inventory: ' + ((err.data && err.data.error) || err.statusText || 'Server error'));
                });
            };

            $scope.unfreezeInstitution = function (inst) {
                if (!confirm('Unfreeze ' + inst.name + ' in DAGU?')) {
                    return;
                }
                $scope.working = true;
                $http.post(API_BASE + '/dagu/unfreeze', {
                    institution_id: inst.institutionId
                }).then(function (res) {
                    $scope.working = false;
                    applyOverview(res.data);
                    showSaved(inst.name + ' unfrozen successfully.');
                }, function (err) {
                    $scope.working = false;
                    showError('Failed to unfreeze unit: ' + ((err.data && err.data.error) || err.statusText || 'Server error'));
                });
            };

            $scope.loadOverview();
        }
    ]);
