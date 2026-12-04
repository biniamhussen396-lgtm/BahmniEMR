'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsSponsorMappingsController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = true;
        $scope.matching = false;
        $scope.items = [];
        $scope.daguSponsors = [];
        $scope.orphans = [];
        $scope.searchText = '';
        $scope.filter = 'all';
        $scope.statusBanner = null;

        var banner = function (success, message) {
            $scope.statusBanner = { success: success, message: message };
        };

        var errMsg = function (err) {
            return (err && (err.error || err.message)) || 'Request failed';
        };

        var load = function () {
            $scope.loading = true;
            return eaptsConfigService.getSponsorMappings().then(function (res) {
                $scope.daguSponsors = res.daguSponsors || [];
                $scope.orphans = res.orphans || [];
                $scope.items = (res.items || []).map(function (i) {
                    i.selectedSponsorId = i.daguSponsorId;
                    return i;
                });
            }).catch(function (err) {
                banner(false, 'Could not load sponsor mappings: ' + errMsg(err));
            }).finally(function () {
                $scope.loading = false;
            });
        };

        $scope.counts = function () {
            var mapped = $scope.items.filter(function (i) { return i.daguSponsorId; }).length;
            return { total: $scope.items.length, mapped: mapped, unmapped: $scope.items.length - mapped };
        };

        $scope.visibleItems = function () {
            var q = ($scope.searchText || '').toLowerCase();
            return $scope.items.filter(function (i) {
                if ($scope.filter === 'mapped' && !i.daguSponsorId) return false;
                if ($scope.filter === 'unmapped' && i.daguSponsorId) return false;
                if (!q) return true;
                return (i.openmrsName || '').toLowerCase().indexOf(q) !== -1 ||
                    (i.daguSponsorName || '').toLowerCase().indexOf(q) !== -1;
            });
        };

        $scope.isDirty = function (item) {
            return item.selectedSponsorId && Number(item.selectedSponsorId) !== Number(item.daguSponsorId);
        };

        $scope.save = function (item) {
            if (!item.selectedSponsorId) return;
            item.saving = true;
            eaptsConfigService.saveSponsorMapping(item.openmrsConceptUuid, item.selectedSponsorId).then(function (res) {
                banner(true, res.message || 'Mapping saved');
                return load();
            }).catch(function (err) {
                banner(false, 'Save failed: ' + errMsg(err));
            }).finally(function () {
                item.saving = false;
            });
        };

        $scope.remove = function (item) {
            if (!item.daguSponsorId) return;
            item.saving = true;
            eaptsConfigService.removeSponsorMapping(item.openmrsConceptUuid).then(function () {
                banner(true, 'Mapping removed for ' + item.openmrsName);
                return load();
            }).catch(function (err) {
                banner(false, 'Remove failed: ' + errMsg(err));
            }).finally(function () {
                item.saving = false;
            });
        };

        $scope.removeOrphan = function (o) {
            eaptsConfigService.removeSponsorMapping(o.openmrs_concept_uuid).then(load);
        };

        $scope.autoMatch = function () {
            $scope.matching = true;
            eaptsConfigService.autoMatchSponsors().then(function (res) {
                banner(true, 'Auto-match by name: ' + (res.mapped || []).length + ' mapped, ' +
                    (res.unmatched || []).length + ' without a Dagu sponsor of the same name. Manual mappings were kept.');
                return load();
            }).catch(function (err) {
                banner(false, 'Auto-match failed: ' + errMsg(err));
            }).finally(function () {
                $scope.matching = false;
            });
        };

        $scope.reload = load;

        load();
    }]);
