'use strict';

angular.module('bahmni.emr.eapts')
    .factory('eaptsConfigService', ['$http', '$q', function ($http, $q) {

        var DAGU_BASE = '/dagu';
        var EAPTS_BASE = '/eapts';

        var handleResponse = function (response) {
            return response.data;
        };

        var handleError = function (error) {
            return $q.reject(error.data || { error: 'Request failed' });
        };

        // Dagu API
        var daguLogin = function (username, password) {
            return $http.post(DAGU_BASE + '/auth/login', { username: username, password: password })
                .then(handleResponse, handleError);
        };

        var getDispensingUnits = function (institutionId) {
            return $http.get(DAGU_BASE + '/dispensing-units', { params: { institutionId: institutionId } })
                .then(handleResponse, handleError);
        };

        var getStores = function (institutionId) {
            return $http.get(DAGU_BASE + '/stores', { params: { institutionId: institutionId } })
                .then(handleResponse, handleError);
        };

        var getRegions = function () {
            return $http.get(DAGU_BASE + '/regions').then(handleResponse, handleError);
        };

        var getZones = function (regionId) {
            return $http.get(DAGU_BASE + '/zones', { params: { regionId: regionId } })
                .then(handleResponse, handleError);
        };

        var getWoredas = function (zoneId) {
            return $http.get(DAGU_BASE + '/woredas', { params: { zoneId: zoneId } })
                .then(handleResponse, handleError);
        };

        var getFacilities = function (woredaId) {
            return $http.get(DAGU_BASE + '/facilities', { params: { woredaId: woredaId } })
                .then(handleResponse, handleError);
        };

        var getInstitutions = function (facilityId) {
            return $http.get(DAGU_BASE + '/institutions', { params: { facilityId: facilityId } })
                .then(handleResponse, handleError);
        };

        var getLookupItems = function (institutionId) {
            return $http.get(DAGU_BASE + '/lookup/items', { params: { institutionId: institutionId } })
                .then(handleResponse, handleError);
        };

        var getLookupFrequencies = function () {
            return $http.get(DAGU_BASE + '/lookup/frequencies').then(handleResponse, handleError);
        };

        var getLookupDiagnoses = function () {
            return $http.get(DAGU_BASE + '/lookup/diagnoses').then(handleResponse, handleError);
        };

        var getPharmacyDashboard = function (institutionId) {
            return $http.get(DAGU_BASE + '/pharmacy/dashboard', { params: { institutionId: institutionId } })
                .then(handleResponse, handleError);
        };

        var getPharmacyStockStatus = function (institutionId) {
            return $http.get(DAGU_BASE + '/pharmacy/stock-status', { params: { institutionId: institutionId } })
                .then(handleResponse, handleError);
        };

        var sendEMRPrescription = function (data) {
            return $http.post(DAGU_BASE + '/prescription', data).then(handleResponse, handleError);
        };

        // EAPTS Mediator
        var fetchPrescriptions = function () {
            return $http.get(EAPTS_BASE + '/fetch').then(handleResponse, handleError);
        };

        var fetchSinglePrescription = function (encounterUuid) {
            return $http.post(EAPTS_BASE + '/fetch-single', { encounterUuid: encounterUuid })
                .then(handleResponse, handleError);
        };

        var triggerDrugSync = function (itemUuid) {
            if (itemUuid) {
                return $http.post(EAPTS_BASE + '/drugSync', { itemUuid: itemUuid }).then(handleResponse, handleError);
            }
            return $http.get(EAPTS_BASE + '/drugSync').then(handleResponse, handleError);
        };

        var getDrugCatalogStatus = function (refresh) {
            var url = EAPTS_BASE + '/drug-catalog-status' + (refresh ? '?refresh=1' : '');
            return $http.get(url).then(handleResponse, handleError);
        };

        var triggerDispenseSync = function () {
            return $http.get(EAPTS_BASE + '/drugDispense').then(handleResponse, handleError);
        };

        var triggerDtpSync = function () {
            return $http.get(EAPTS_BASE + '/dtpCase').then(handleResponse, handleError);
        };

        var triggerAddressSync = function () {
            return $http.get(EAPTS_BASE + '/addressSync').then(handleResponse, handleError);
        };

        var getInstitutionsList = function () {
            return $http.get(EAPTS_BASE + '/institutions').then(handleResponse, handleError);
        };

        var setInstitution = function (institutionId, name) {
            return $http.post(EAPTS_BASE + '/setInstitution', { institutionId: institutionId, name: name })
                .then(handleResponse, handleError);
        };

        var getConfigState = function () {
            return $http.get(EAPTS_BASE + '/config-state').then(handleResponse, handleError);
        };

        var saveLocationMapping = function (payload) {
            return $http.post(EAPTS_BASE + '/location-mapping', payload).then(handleResponse, handleError);
        };

        var getSyncStatus = function () {
            return $http.get(EAPTS_BASE + '/fetch').then(handleResponse, handleError);
        };

        // Dagu Config
        var getDaguConfig = function () {
            return $http.get(DAGU_BASE + '/config').then(handleResponse, handleError);
        };

        var updateDaguConfig = function (config) {
            return $http.post(DAGU_BASE + '/config', config).then(handleResponse, handleError);
        };

        var testDaguConnection = function () {
            return $http.get(DAGU_BASE + '/test-connection').then(handleResponse, handleError);
        };

        var getDuItems = function (institutionId) {
            return $http.get(DAGU_BASE + '/du-items', { params: { institutionId: institutionId } })
                .then(handleResponse, handleError);
        };

        var getPrescriptionMappings = function () {
            return $http.get(EAPTS_BASE + '/prescription-mappings').then(handleResponse, handleError);
        };

        var savePrescriptionMappings = function (payload) {
            return $http.post(EAPTS_BASE + '/prescription-mappings', payload).then(handleResponse, handleError);
        };

        var syncPrescriptionMappings = function (force) {
            return $http.post(EAPTS_BASE + '/prescription-mappings/sync', { force: !!force }).then(handleResponse, handleError);
        };

        var getOpenMrsVocabulary = function () {
            return $http.get(EAPTS_BASE + '/prescription-mappings/openmrs-vocabulary').then(handleResponse, handleError);
        };

        var getRecentPrescriptions = function () {
            return $http.get(EAPTS_BASE + '/recent-prescriptions').then(handleResponse, handleError);
        };

        var sendPrescription = function (payload) {
            return $http.post(EAPTS_BASE + '/send-prescription', payload).then(handleResponse, handleError);
        };

        var getLogs = function (category) {
            return $http.get(EAPTS_BASE + '/logs', { params: { category: category || 'all' } }).then(handleResponse, handleError);
        };

        var clearLogs = function () {
            return $http.post(EAPTS_BASE + '/logs/clear', {}).then(handleResponse, handleError);
        };

        // Sponsor mapping (OpenMRS CreditCompany -> Dagu sponsor)
        var getSponsorMappings = function () {
            return $http.get(EAPTS_BASE + '/sponsor-mappings').then(handleResponse, handleError);
        };

        var autoMatchSponsors = function () {
            return $http.post(EAPTS_BASE + '/sponsor-mappings/sync', {}).then(handleResponse, handleError);
        };

        var saveSponsorMapping = function (openmrsConceptUuid, daguSponsorId) {
            return $http.post(EAPTS_BASE + '/sponsor-mappings', { openmrsConceptUuid: openmrsConceptUuid, daguSponsorId: daguSponsorId })
                .then(handleResponse, handleError);
        };

        var removeSponsorMapping = function (openmrsConceptUuid) {
            return $http.post(EAPTS_BASE + '/sponsor-mappings/remove', { openmrsConceptUuid: openmrsConceptUuid })
                .then(handleResponse, handleError);
        };

        return {
            getSponsorMappings: getSponsorMappings,
            autoMatchSponsors: autoMatchSponsors,
            saveSponsorMapping: saveSponsorMapping,
            removeSponsorMapping: removeSponsorMapping,
            daguLogin: daguLogin,
            getDispensingUnits: getDispensingUnits,
            getStores: getStores,
            getRegions: getRegions,
            getZones: getZones,
            getWoredas: getWoredas,
            getFacilities: getFacilities,
            getInstitutions: getInstitutions,
            getLookupItems: getLookupItems,
            getLookupFrequencies: getLookupFrequencies,
            getLookupDiagnoses: getLookupDiagnoses,
            getPharmacyDashboard: getPharmacyDashboard,
            getPharmacyStockStatus: getPharmacyStockStatus,
            sendEMRPrescription: sendEMRPrescription,
            fetchPrescriptions: fetchPrescriptions,
            fetchSinglePrescription: fetchSinglePrescription,
            triggerDrugSync: triggerDrugSync,
            getDrugCatalogStatus: getDrugCatalogStatus,
            triggerDispenseSync: triggerDispenseSync,
            triggerDtpSync: triggerDtpSync,
            triggerAddressSync: triggerAddressSync,
            getInstitutionsList: getInstitutionsList,
            setInstitution: setInstitution,
            getConfigState: getConfigState,
            saveLocationMapping: saveLocationMapping,
            getSyncStatus: getSyncStatus,
            getDaguConfig: getDaguConfig,
            updateDaguConfig: updateDaguConfig,
            testDaguConnection: testDaguConnection,
            getDuItems: getDuItems,
            getPrescriptionMappings: getPrescriptionMappings,
            savePrescriptionMappings: savePrescriptionMappings,
            syncPrescriptionMappings: syncPrescriptionMappings,
            getOpenMrsVocabulary: getOpenMrsVocabulary,
            getRecentPrescriptions: getRecentPrescriptions,
            sendPrescription: sendPrescription,
            getLogs: getLogs,
            clearLogs: clearLogs
        };
    }]);
