'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsInstitutionConfigController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = false;
        $scope.loadingInstitutions = true;
        $scope.allInstitutions = [];
        $scope.institutions = [];
        $scope.selectedInstitution = null;
        $scope.activeInstitution = null;
        $scope.regions = [];
        $scope.zones = [];
        $scope.woredas = [];
        $scope.facilities = [];
        $scope.selectedRegion = null;
        $scope.selectedZone = null;
        $scope.selectedWoreda = null;
        $scope.selectedFacility = null;
        $scope.searchQuery = '';
        $scope.saveResult = null;
        $scope.mappingSaveResult = null;
        $scope.regionError = null;
        $scope.daguApiInfo = null;
        $scope.locationMappings = [];
        $scope.newMapping = { bahmniName: '', daguUuid: '' };
        $scope.savingDefault = false;
        $scope.savingMappings = false;

        var extractList = function (response) {
            if (!response) return [];
            if (Array.isArray(response)) return response;
            if (!response.data) return [];
            var d = response.data;
            if (Array.isArray(d)) return d;
            if (d.model && Array.isArray(d.model)) return d.model;
            if (d.data && Array.isArray(d.data)) return d.data;
            return [];
        };

        var extractHierarchy = function (institutions) {
            var regionMap = {};
            var zoneMap = {};
            var woredaMap = {};
            var facilityMap = {};
            institutions.forEach(function (inst) {
                if (inst.woreda && inst.woreda.zone && inst.woreda.zone.region) {
                    var r = inst.woreda.zone.region;
                    if (!regionMap[r.rowguid]) regionMap[r.rowguid] = { rowguid: r.rowguid, name: r.name, id: r.id };
                    var z = inst.woreda.zone;
                    if (!zoneMap[z.rowguid]) zoneMap[z.rowguid] = { rowguid: z.rowguid, name: z.name, id: z.id, regionRowguid: r.rowguid };
                    var w = inst.woreda;
                    if (!woredaMap[w.rowguid]) woredaMap[w.rowguid] = { rowguid: w.rowguid, name: w.name, id: w.id, zoneRowguid: z.rowguid };
                }
                if (inst.parentInstitution && inst.parentInstitution.rowguid) {
                    var f = inst.parentInstitution;
                    if (!facilityMap[f.rowguid]) facilityMap[f.rowguid] = { rowguid: f.rowguid, name: f.name, woredaRowguid: inst.woreda ? inst.woreda.rowguid : null };
                }
            });
            return {
                regions: Object.values(regionMap),
                zones: Object.values(zoneMap),
                woredas: Object.values(woredaMap),
                facilities: Object.values(facilityMap)
            };
        };

        $scope.getTypeLabel = function (inst) {
            if (!inst || !inst.institutionType) return 'Dispensing Unit';
            if (typeof inst.institutionType === 'string') return inst.institutionType;
            var name = inst.institutionType.name || 'Dispensing Unit';
            var code = inst.institutionType.code ? ' (' + inst.institutionType.code + ')' : '';
            return name + code;
        };

        $scope.isDaguUuidValid = function (uuid) {
            if (!uuid || $scope.allInstitutions.length === 0) return true;
            return $scope.allInstitutions.some(function (i) { return i.rowguid === uuid; });
        };

        $scope.filteredInstitutions = function () {
            var q = ($scope.searchQuery || '').trim().toLowerCase();
            if (!q) return $scope.institutions;
            return $scope.institutions.filter(function (inst) {
                var n = (inst.name || '').toLowerCase();
                var u = (inst.rowguid || '').toLowerCase();
                var w = (inst.woreda && inst.woreda.name ? inst.woreda.name : '').toLowerCase();
                return n.indexOf(q) !== -1 || u.indexOf(q) !== -1 || w.indexOf(q) !== -1;
            });
        };

        var loadConfigState = function () {
            eaptsConfigService.getConfigState().then(function (res) {
                if (res && res.selectedInstitution) {
                    $scope.activeInstitution = res.selectedInstitution;
                }
                if (res && res.locationMapping && res.locationMapping.locationInstitutionMap) {
                    var mapObj = res.locationMapping.locationInstitutionMap;
                    $scope.locationMappings = Object.keys(mapObj).map(function (k) {
                        return { bahmniName: k, daguUuid: mapObj[k] };
                    });
                }
            });
            eaptsConfigService.getDaguConfig().then(function (res) {
                if (res && res.data) {
                    $scope.daguApiInfo = res.data;
                }
            });
        };

        var init = function () {
            loadConfigState();
            $scope.loadingInstitutions = true;
            eaptsConfigService.getInstitutionsList().then(function (response) {
                $scope.allInstitutions = extractList(response);
                var hier = extractHierarchy($scope.allInstitutions);
                $scope.regions = hier.regions;
                $scope.zones = hier.zones;
                $scope.woredas = hier.woredas;
                $scope.facilities = hier.facilities;
                $scope.institutions = $scope.allInstitutions;
                if ($scope.regions.length === 1) {
                    $scope.selectedRegion = $scope.regions[0].rowguid;
                    $scope.loadZones($scope.selectedRegion);
                }
                $scope.loadingInstitutions = false;
                if ($scope.allInstitutions.length === 0) {
                    $scope.regionError = 'No dispensing units returned from Dagu API.';
                }
            }).catch(function (err) {
                $scope.loadingInstitutions = false;
                $scope.regionError = (err && err.error) ? ('Dagu API unreachable: ' + err.error) : 'Could not load institutions from Dagu API. Configure Dagu API URL first.';
            });
        };

        $scope.resetFilters = function () {
            $scope.selectedRegion = null;
            $scope.selectedZone = null;
            $scope.selectedWoreda = null;
            $scope.selectedFacility = null;
            $scope.searchQuery = '';
            var hier = extractHierarchy($scope.allInstitutions);
            $scope.zones = hier.zones;
            $scope.woredas = hier.woredas;
            $scope.facilities = hier.facilities;
            $scope.institutions = $scope.allInstitutions;
        };

        $scope.loadZones = function (regionId) {
            $scope.selectedZone = null;
            $scope.selectedWoreda = null;
            $scope.selectedFacility = null;
            $scope.zones = [];
            $scope.woredas = [];
            $scope.facilities = [];
            if (!regionId) {
                $scope.resetFilters();
                return;
            }
            var filtered = $scope.allInstitutions.filter(function (i) {
                return i.woreda && i.woreda.zone && i.woreda.zone.region && i.woreda.zone.region.rowguid === regionId;
            });
            $scope.institutions = filtered;
            var zoneMap = {};
            filtered.forEach(function (i) {
                if (i.woreda && i.woreda.zone && !zoneMap[i.woreda.zone.rowguid]) {
                    zoneMap[i.woreda.zone.rowguid] = { rowguid: i.woreda.zone.rowguid, name: i.woreda.zone.name };
                }
            });
            $scope.zones = Object.values(zoneMap);
            if ($scope.zones.length === 1) {
                $scope.selectedZone = $scope.zones[0].rowguid;
                $scope.loadWoredas($scope.selectedZone);
            }
        };

        $scope.loadWoredas = function (zoneId) {
            $scope.selectedWoreda = null;
            $scope.selectedFacility = null;
            $scope.woredas = [];
            $scope.facilities = [];
            if (!zoneId) return;
            var filtered = $scope.allInstitutions.filter(function (i) {
                return i.woreda && i.woreda.zone && i.woreda.zone.rowguid === zoneId;
            });
            $scope.institutions = filtered;
            var woredaMap = {};
            filtered.forEach(function (i) {
                if (i.woreda && !woredaMap[i.woreda.rowguid]) {
                    woredaMap[i.woreda.rowguid] = { rowguid: i.woreda.rowguid, name: i.woreda.name };
                }
            });
            $scope.woredas = Object.values(woredaMap);
            if ($scope.woredas.length === 1) {
                $scope.selectedWoreda = $scope.woredas[0].rowguid;
                $scope.loadFacilities($scope.selectedWoreda);
            }
        };

        $scope.loadFacilities = function (woredaId) {
            $scope.selectedFacility = null;
            $scope.facilities = [];
            if (!woredaId) return;
            var filtered = $scope.allInstitutions.filter(function (i) {
                return i.woreda && i.woreda.rowguid === woredaId;
            });
            $scope.institutions = filtered;
            var facilityMap = {};
            filtered.forEach(function (i) {
                if (i.parentInstitution && !facilityMap[i.parentInstitution.rowguid]) {
                    facilityMap[i.parentInstitution.rowguid] = { rowguid: i.parentInstitution.rowguid, name: i.parentInstitution.name };
                }
            });
            $scope.facilities = Object.values(facilityMap);
            if ($scope.facilities.length === 1) {
                $scope.selectedFacility = $scope.facilities[0].rowguid;
                $scope.loadInstitutions($scope.selectedFacility);
            }
        };

        $scope.loadInstitutions = function (facilityId) {
            if (!facilityId) {
                $scope.institutions = $scope.allInstitutions;
                return;
            }
            $scope.institutions = $scope.allInstitutions.filter(function (i) {
                return i.parentInstitution && i.parentInstitution.rowguid === facilityId;
            });
        };

        $scope.setAsDefault = function (inst) {
            if (!inst) return;
            $scope.selectedInstitution = inst;
            $scope.savingDefault = true;
            $scope.saveResult = null;
            eaptsConfigService.setInstitution(inst.rowguid, inst.name).then(function (res) {
                $scope.savingDefault = false;
                $scope.activeInstitution = (res && res.selectedInstitution) || { institutionId: inst.rowguid, name: inst.name };
                $scope.saveResult = { success: true, message: 'Default dispensing unit saved: ' + inst.name };
            }).catch(function (error) {
                $scope.savingDefault = false;
                $scope.saveResult = { success: false, message: 'Save failed: ' + (error.error || 'Unknown error') };
            });
        };

        $scope.addLocationMapping = function () {
            var name = ($scope.newMapping.bahmniName || '').trim();
            var uuid = ($scope.newMapping.daguUuid || '').trim();
            if (!name || !uuid) {
                $scope.mappingSaveResult = { success: false, message: 'Enter a Bahmni location name and select a Dagu dispensing unit.' };
                return;
            }
            var existing = $scope.locationMappings.find(function (m) { return m.bahmniName.toLowerCase() === name.toLowerCase(); });
            if (existing) {
                existing.daguUuid = uuid;
            } else {
                $scope.locationMappings.push({ bahmniName: name, daguUuid: uuid });
            }
            $scope.newMapping = { bahmniName: '', daguUuid: '' };
            $scope.saveAllMappings();
        };

        $scope.removeLocationMapping = function (idx) {
            $scope.locationMappings.splice(idx, 1);
            $scope.saveAllMappings();
        };

        $scope.saveAllMappings = function () {
            var mapObj = {};
            $scope.locationMappings.forEach(function (m) {
                var k = (m.bahmniName || '').trim();
                if (k && m.daguUuid) {
                    mapObj[k] = m.daguUuid;
                }
            });
            $scope.savingMappings = true;
            $scope.mappingSaveResult = null;
            eaptsConfigService.saveLocationMapping({ locationInstitutionMap: mapObj }).then(function () {
                $scope.savingMappings = false;
                $scope.mappingSaveResult = { success: true, message: 'Location mappings saved (' + Object.keys(mapObj).length + ' rules).' };
            }).catch(function (err) {
                $scope.savingMappings = false;
                $scope.mappingSaveResult = { success: false, message: 'Failed to save mappings: ' + (err.error || 'Unknown error') };
            });
        };

        init();
    }]);
