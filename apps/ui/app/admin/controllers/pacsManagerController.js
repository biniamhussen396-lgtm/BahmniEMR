'use strict';

angular.module('bahmni.admin')
    .controller('PacsManagerController', ['$scope', '$http',
        function ($scope, $http) {
            var API_BASE = '/backup-api';

            $scope.loading = false;
            $scope.saving = false;
            $scope.savedBanner = '';
            $scope.errorBanner = '';
            $scope.containers = [];
            $scope.modalities = [];
            $scope.aes = [];
            $scope.failedEvents = 0;
            $scope.openmrsConfig = {
                pacsConfig: 'DCM4CHEE@bahmni-standard-dcm4chee-1:11112',
                mandatory: 'false',
                started: 'true',
                retrieveTags: ''
            };
            $scope.editingModality = null;
            $scope.editingAe = null;

            var applyOverview = function (data) {
                $scope.containers = (data && data.containers) || [];
                $scope.modalities = ((data && data.modalities) || []).map(function (m) {
                    m.port = parseInt(m.port, 10) || 2575;
                    m.timeout = parseInt(m.timeout, 10) || 3000;
                    return m;
                });
                $scope.aes = ((data && data.aes) || []).map(function (a) {
                    a.port = parseInt(a.port, 10) || 11112;
                    return a;
                });
                $scope.failedEvents = (data && data.failed_events) || 0;
                if (data && data.openmrs_config) {
                    $scope.openmrsConfig = data.openmrs_config;
                }
            };

            $scope.loadOverview = function () {
                $scope.loading = true;
                $scope.errorBanner = '';
                $http.get(API_BASE + '/api/pacs/overview').then(function (resp) {
                    applyOverview(resp.data);
                    $scope.loading = false;
                }, function (err) {
                    $scope.loading = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to load PACS configuration.';
                });
            };

            $scope.saveOpenmrsConfig = function () {
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/openmrs-config', $scope.openmrsConfig).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Saved OpenMRS PACS query configuration.';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save OpenMRS PACS config.';
                });
            };

            $scope.startAddModality = function () {
                $scope.editingModality = { id: '', name: '', description: '', ip: 'dcm4chee', port: 2575, timeout: 3000 };
            };
            $scope.startEditModality = function (m) {
                $scope.editingModality = angular.copy(m);
            };
            $scope.cancelEditModality = function () {
                $scope.editingModality = null;
            };
            $scope.saveModality = function () {
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/modality/save', $scope.editingModality).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Saved PACS modality "' + $scope.editingModality.name + '".';
                    $scope.editingModality = null;
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save PACS modality.';
                });
            };
            $scope.deleteModality = function (m) {
                if (!window.confirm('Delete PACS modality "' + m.name + '"?')) {
                    return;
                }
                $scope.saving = true;
                $http.post(API_BASE + '/api/pacs/modality/delete', { id: m.id }).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Deleted PACS modality "' + m.name + '".';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to delete PACS modality.';
                });
            };

            $scope.startAddAe = function () {
                $scope.editingAe = { pk: '', aet: '', hostname: '', port: 11112, ae_desc: '' };
            };
            $scope.startEditAe = function (a) {
                $scope.editingAe = angular.copy(a);
            };
            $scope.cancelEditAe = function () {
                $scope.editingAe = null;
            };
            $scope.saveAe = function () {
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/ae/save', $scope.editingAe).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Saved DCM4CHEE AE Title "' + $scope.editingAe.aet + '".';
                    $scope.editingAe = null;
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save AE Title.';
                });
            };
            $scope.deleteAe = function (a) {
                if (!window.confirm('Delete DCM4CHEE AE Title "' + a.aet + '"?')) {
                    return;
                }
                $scope.saving = true;
                $http.post(API_BASE + '/api/pacs/ae/delete', { pk: a.pk }).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Deleted AE Title "' + a.aet + '".';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to delete AE Title.';
                });
            };

            $scope.clearFailedEvents = function () {
                if (!window.confirm('Clear all ' + $scope.failedEvents + ' failed PACS integration events?')) {
                    return;
                }
                $scope.saving = true;
                $http.post(API_BASE + '/api/pacs/failed-events/clear', {}).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Cleared PACS integration failed events.';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to clear failed events.';
                });
            };

            $scope.restartContainer = function (name) {
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/service/restart', { container: name }).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Restarted ' + name + '.';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to restart ' + name + '.';
                });
            };

            $scope.loadOverview();
        }]);
