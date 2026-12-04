'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsDashboardController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = false;
        $scope.stats = {
            totalSynced: 0,
            lastSyncTime: 'Never',
            dispenseCount: 0,
            drugCount: 0,
            addressCount: 0,
            dtpCount: 0
        };
        $scope.recentActivity = [];
        $scope.connectionStatus = 'pending';

        $scope.tiles = [
            { label: 'Prescription Sync', icon: 'fa-exchange', state: 'prescriptionSync', color: '#337ab7' },
            { label: 'Prescription Mappings', icon: 'fa-random', state: 'prescriptionMappings', color: '#6f42c1' },
            { label: 'Sponsor Mappings', icon: 'fa-handshake-o', state: 'sponsorMappings', color: '#20c997' },
            { label: 'Dispense Sync', icon: 'fa-medkit', state: 'dispenseSync', color: '#5cb85c' },
            { label: 'Drug & Supply Sync', icon: 'fa-flask', state: 'drugSync', color: '#f0ad4e' },
            { label: 'Institution Config', icon: 'fa-hospital-o', state: 'institutionConfig', color: '#5bc0de' },
            { label: 'Dagu API', icon: 'fa-server', state: 'daguApi', color: '#d9534f' },
            { label: 'Sync Logs', icon: 'fa-file-text-o', state: 'logs', color: '#999' }
        ];

        var init = function () {
            $scope.connectionStatus = 'pending';
            eaptsConfigService.testDaguConnection().then(function (response) {
                if (response && response.success) {
                    $scope.connectionStatus = 'ok';
                    $scope.stats.lastSyncTime = new Date().toLocaleString();
                } else {
                    $scope.connectionStatus = 'error';
                }
            }).catch(function () {
                $scope.connectionStatus = 'error';
            });
        };

        $scope.testConnection = function () {
            $scope.connectionStatus = 'pending';
            eaptsConfigService.testDaguConnection().then(function (response) {
                $scope.connectionStatus = (response && response.success) ? 'ok' : 'error';
            }).catch(function () {
                $scope.connectionStatus = 'error';
            });
        };

        $scope.triggerFullSync = function () {
            $scope.syncing = true;
            eaptsConfigService.fetchPrescriptions().then(function () {
                $scope.syncing = false;
                $scope.stats.lastSyncTime = new Date().toLocaleString();
            }).catch(function () {
                $scope.syncing = false;
            });
        };

        init();
    }]);
