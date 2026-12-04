'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsDrugSyncController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = false;
        $scope.loadingCatalog = true;
        $scope.syncing = false;
        $scope.syncingUuid = null;
        $scope.syncResult = null;
        $scope.catalogError = null;
        $scope.activeFilter = 'all'; // 'all', 'pending', 'synced', 'notInDagu'
        $scope.searchQuery = '';
        $scope.summary = { daguCount: 0, openmrsCount: 0, syncedCount: 0, pendingSyncCount: 0, notInDaguCount: 0 };
        $scope.daguItems = [];
        $scope.openmrsOnly = [];
        $scope.updatedAt = null;

        var loadCatalog = function (refresh) {
            $scope.loadingCatalog = true;
            $scope.catalogError = null;
            eaptsConfigService.getDrugCatalogStatus(refresh).then(function (data) {
                $scope.loadingCatalog = false;
                if (data && data.success) {
                    $scope.summary = data.summary || $scope.summary;
                    $scope.daguItems = data.daguItems || [];
                    $scope.openmrsOnly = data.openmrsOnly || [];
                    $scope.updatedAt = data.updatedAt;
                } else {
                    $scope.catalogError = (data && data.error) || 'Could not load Dagu drug catalog comparison.';
                }
            }).catch(function (err) {
                $scope.loadingCatalog = false;
                $scope.catalogError = (err && err.error) || 'Failed to load catalog from Dagu / OpenMRS.';
            });
        };

        $scope.refreshCatalog = function () {
            loadCatalog(true);
        };

        $scope.setFilter = function (f) {
            $scope.activeFilter = f;
        };

        $scope.filteredRows = function () {
            var q = ($scope.searchQuery || '').trim().toLowerCase();
            var list;
            if ($scope.activeFilter === 'notInDagu') {
                list = $scope.openmrsOnly;
            } else if ($scope.activeFilter === 'pending') {
                list = $scope.daguItems.filter(function (i) { return !i.inOpenMrs; });
            } else if ($scope.activeFilter === 'synced') {
                list = $scope.daguItems.filter(function (i) { return i.inOpenMrs; });
            } else {
                list = $scope.daguItems;
            }
            if (!q) return list;
            return list.filter(function (row) {
                var text = [
                    row.productName, row.genericName, row.name,
                    row.conceptName, row.itemUuid, row.uuid, row.dosage, row.dosageForm
                ].join(' ').toLowerCase();
                return text.indexOf(q) !== -1;
            });
        };

        $scope.syncDrugs = function () {
            $scope.syncing = true;
            $scope.syncResult = null;
            eaptsConfigService.triggerDrugSync().then(function (res) {
                $scope.syncing = false;
                if (res && res.success !== false) {
                    $scope.syncResult = {
                        success: true,
                        message: 'Catalog sync complete — Added: ' + (res.added || 0) + ', Already synced: ' + (res.alreadyInOpenMrs || 0) + ', Failed: ' + (res.failed || 0),
                        data: res
                    };
                    loadCatalog(true);
                } else {
                    $scope.syncResult = { success: false, message: (res && res.error) || 'Drug sync failed', data: res };
                }
            }).catch(function (error) {
                $scope.syncing = false;
                $scope.syncResult = { success: false, message: 'Sync failed: ' + ((error && error.error) || 'Unknown error') };
            });
        };

        $scope.syncSingleItem = function (item) {
            if (!item || !item.itemUuid) return;
            $scope.syncingUuid = item.itemUuid;
            $scope.syncResult = null;
            eaptsConfigService.triggerDrugSync(item.itemUuid).then(function (res) {
                $scope.syncingUuid = null;
                if (res && res.success) {
                    $scope.syncResult = {
                        success: (res.failed || 0) === 0,
                        message: item.productName + ' — Added: ' + (res.added || 0) + ', Already exists: ' + (res.alreadyInOpenMrs || 0) + ', Failed: ' + (res.failed || 0),
                        data: res
                    };
                    loadCatalog(true);
                } else {
                    $scope.syncResult = { success: false, message: (res && res.error) || 'Failed to sync drug', data: res };
                }
            }).catch(function (error) {
                $scope.syncingUuid = null;
                $scope.syncResult = { success: false, message: 'Sync failed: ' + ((error && error.error) || 'Unknown error') };
            });
        };

        loadCatalog(false);
    }]);
