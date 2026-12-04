'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsPrescriptionSyncController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = true;
        $scope.syncing = false;
        $scope.syncResult = null;
        $scope.encounterUuid = '';
        $scope.checkpointOrderNumber = null;
        $scope.recentEmr = [];
        $scope.ledger = [];
        $scope.sendingEnc = {};

        var loadOverview = function () {
            $scope.loading = true;
            eaptsConfigService.getRecentPrescriptions().then(function (res) {
                $scope.checkpointOrderNumber = res.checkpointOrderNumber;
                $scope.recentEmr = res.recentEmr || [];
                $scope.ledger = res.ledger || [];
                $scope.loading = false;
            }).catch(function () {
                $scope.loading = false;
            });
        };

        $scope.refresh = function () {
            loadOverview();
        };

        $scope.syncAll = function () {
            $scope.syncing = true;
            $scope.syncResult = null;
            eaptsConfigService.fetchPrescriptions().then(function (response) {
                $scope.syncResult = {
                    success: response.success !== false,
                    message: response.message || ('Synced: ' + (response.synced || 0) + ', Failed: ' + (response.failed || 0)),
                    data: response
                };
                $scope.syncing = false;
                loadOverview();
            }).catch(function (error) {
                $scope.syncResult = { success: false, message: 'Sync failed: ' + (error.error || 'Unknown error') };
                $scope.syncing = false;
            });
        };

        $scope.syncSingle = function () {
            if (!$scope.encounterUuid) return;
            $scope.syncing = true;
            $scope.syncResult = null;
            eaptsConfigService.fetchSinglePrescription($scope.encounterUuid).then(function (response) {
                $scope.syncResult = {
                    success: response.success !== false,
                    message: response.message || 'Single prescription synced',
                    data: response
                };
                $scope.syncing = false;
                loadOverview();
            }).catch(function (error) {
                $scope.syncResult = { success: false, message: 'Sync failed: ' + (error.error || 'Unknown error') };
                $scope.syncing = false;
            });
        };

        $scope.resendEncounter = function (row) {
            if (!row || !row.encounterUuid) return;
            $scope.sendingEnc[row.encounterUuid] = true;
            $scope.syncResult = null;
            eaptsConfigService.sendPrescription({
                encounterUuid: row.encounterUuid,
                orderNumber: (row.orderNumbers && row.orderNumbers[0]) || null,
                dispensingUnit: row.dispensingUnit || '',
                force: true
            }).then(function (res) {
                $scope.sendingEnc[row.encounterUuid] = false;
                $scope.syncResult = { success: !!res.success, message: res.message || 'Sent to Dagu' };
                loadOverview();
            }).catch(function (err) {
                $scope.sendingEnc[row.encounterUuid] = false;
                $scope.syncResult = { success: false, message: (err && (err.message || err.error)) || 'Failed to send' };
            });
        };

        loadOverview();
    }]);
