'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsPrescriptionMappingsController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = true;
        $scope.syncing = false;
        $scope.saving = false;
        $scope.activeTab = 'paymentTypes';
        $scope.searchText = '';
        $scope.statusBanner = null;
        $scope.pushedCount = 0;

        $scope.config = {
            defaults: {},
            daguCatalog: { paymentTypes: [], patientTypes: [], administrations: [], frequencyTypes: [] },
            paymentTypes: {},
            patientTypes: {},
            administrations: {},
            frequencyTypes: {},
            diagnosisTypes: {}
        };
        $scope.openmrsVocab = { dispensingUnitLocations: [], frequencies: [], routes: [] };
        $scope.newMapping = { emrUuid: '', emrName: '', daguRowguid: '', daguId: '' };

        $scope.tabs = [
            { key: 'paymentTypes', label: 'Payment Types', icon: 'fa-credit-card', daguKey: 'paymentTypes' },
            { key: 'patientTypes', label: 'Patient Types', icon: 'fa-user-md', daguKey: 'patientTypes' },
            { key: 'administrations', label: 'Routes / Administration', icon: 'fa-share', daguKey: 'administrations' },
            { key: 'frequencyTypes', label: 'Frequencies', icon: 'fa-clock-o', daguKey: 'frequencyTypes' },
            { key: 'diagnosisTypes', label: 'Diagnoses', icon: 'fa-stethoscope', daguKey: null }
        ];

        $scope.setTab = function (key) {
            $scope.activeTab = key;
            $scope.searchText = '';
            $scope.newMapping = { emrUuid: '', emrName: '', daguRowguid: '', daguId: '' };
        };

        $scope.currentRows = function () {
            var mapObj = $scope.config[$scope.activeTab] || {};
            var q = ($scope.searchText || '').toLowerCase().trim();
            return Object.keys(mapObj).map(function (emrUuid) {
                return { emrUuid: emrUuid, entry: mapObj[emrUuid] };
            }).filter(function (row) {
                if (!q) return true;
                return row.emrUuid.toLowerCase().indexOf(q) !== -1 ||
                    ((row.entry.emrName || '').toLowerCase().indexOf(q) !== -1) ||
                    ((row.entry.daguName || '').toLowerCase().indexOf(q) !== -1);
            });
        };

        $scope.currentDaguOptions = function () {
            var t = $scope.tabs.find(function (x) { return x.key === $scope.activeTab; });
            if (!t || !t.daguKey) return [];
            return ($scope.config.daguCatalog && $scope.config.daguCatalog[t.daguKey]) || [];
        };

        $scope.countForTab = function (key) {
            return Object.keys($scope.config[key] || {}).length;
        };

        $scope.onTargetChange = function (row) {
            var opts = $scope.currentDaguOptions();
            var found = opts.find(function (o) { return o.rowguid === row.entry.daguRowguid; });
            if (found) {
                row.entry.daguId = found.id;
                row.entry.daguName = found.name;
            }
        };

        $scope.addMappingRow = function () {
            var u = ($scope.newMapping.emrUuid || '').trim();
            if (!u) return;
            if (!$scope.config[$scope.activeTab]) $scope.config[$scope.activeTab] = {};
            var opts = $scope.currentDaguOptions();
            var found = opts.find(function (o) { return o.rowguid === $scope.newMapping.daguRowguid; });
            $scope.config[$scope.activeTab][u] = {
                emrName: ($scope.newMapping.emrName || '').trim() || 'Custom Mapping',
                daguId: found ? found.id : (parseInt($scope.newMapping.daguId, 10) || 0),
                daguRowguid: ($scope.newMapping.daguRowguid || '').trim(),
                daguName: found ? found.name : 'Mapped'
            };
            $scope.newMapping = { emrUuid: '', emrName: '', daguRowguid: '', daguId: '' };
        };

        $scope.removeMappingRow = function (emrUuid) {
            if ($scope.config[$scope.activeTab]) {
                delete $scope.config[$scope.activeTab][emrUuid];
            }
        };

        var load = function () {
            $scope.loading = true;
            eaptsConfigService.getPrescriptionMappings().then(function (res) {
                if (res && res.config) {
                    $scope.config = res.config;
                    $scope.pushedCount = res.pushedCount || 0;
                }
                $scope.loading = false;
            }).catch(function (err) {
                $scope.statusBanner = { success: false, message: 'Failed to load mappings: ' + (err.error || 'Unknown') };
                $scope.loading = false;
            });

            eaptsConfigService.getOpenMrsVocabulary().then(function (res) {
                if (res && res.success) $scope.openmrsVocab = res;
            }).catch(function () {});
        };

        $scope.saveAndSync = function (forceSync) {
            $scope.saving = true;
            $scope.statusBanner = null;
            eaptsConfigService.savePrescriptionMappings({
                defaults: $scope.config.defaults,
                paymentTypes: $scope.config.paymentTypes,
                patientTypes: $scope.config.patientTypes,
                administrations: $scope.config.administrations,
                frequencyTypes: $scope.config.frequencyTypes,
                diagnosisTypes: $scope.config.diagnosisTypes
            }).then(function () {
                $scope.syncing = true;
                return eaptsConfigService.syncPrescriptionMappings(!!forceSync);
            }).then(function (syncRes) {
                $scope.saving = false;
                $scope.syncing = false;
                $scope.statusBanner = {
                    success: syncRes.failed === 0,
                    message: 'Saved & synced to Dagu: Pushed ' + syncRes.pushed + ', Already synced ' + syncRes.skipped + ', Failed ' + syncRes.failed
                };
                load();
            }).catch(function (err) {
                $scope.saving = false;
                $scope.syncing = false;
                $scope.statusBanner = { success: false, message: 'Save/Sync error: ' + (err.error || 'Unknown') };
            });
        };

        load();
    }]);
