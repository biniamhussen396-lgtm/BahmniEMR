'use strict';

angular.module('bahmni.admin')
    .controller('PacsManagerController', ['$scope', '$http', '$window',
        function ($scope, $http, $window) {
            var API_BASE = '/backup-api';

            $scope.loading = false;
            $scope.saving = false;
            $scope.savedBanner = '';
            $scope.errorBanner = '';
            $scope.containers = [];
            $scope.modalities = [];
            $scope.aes = [];
            $scope.seenMachines = [];
            $scope.orderTypes = [];
            $scope.failedEvents = 0;
            $scope.facilityHost = ($window.location && $window.location.hostname) || '192.168.10.5';
            $scope.facilitySetup = {
                pacsConfig: 'DCM4CHEE@bahmni-standard-dcm4chee-1:11112',
                dcm4chee_host: 'dcm4chee',
                dcm4chee_hl7_port: 2575
            };
            $scope.openmrsConfig = {
                pacsConfig: 'DCM4CHEE@bahmni-standard-dcm4chee-1:11112',
                mandatory: 'false',
                started: 'true',
                retrieveTags: ''
            };
            $scope.editingModality = null;
            $scope.editingAe = null;
            $scope.newMachine = null;
            $scope.storage = {
                config: {
                    pacs: { mode: 'local', remote_host: '', share_name: 'pacs-archive', username: '', password: '', mount_point: '/mnt/emr-storage/pacs', custom_path: '', migrate_existing: true, free_server_space: false },
                    uploads: { mode: 'local', remote_host: '', share_name: 'emr-uploads', username: '', password: '', mount_point: '/mnt/emr-storage/uploads', custom_path: '', migrate_existing: true, free_server_space: false }
                },
                disk: {},
                volumes: [],
                is_linux_host: false
            };
            $scope.testingStorage = '';
            $scope.applyingStorage = false;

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
                $scope.seenMachines = (data && data.seen_machines) || [];
                $scope.orderTypes = (data && data.order_types) || [];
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
                $http.get(API_BASE + '/api/pacs/storage/overview').then(function (resp) {
                    if (resp.data) {
                        $scope.storage = resp.data;
                    }
                });
            };

            $scope.testStorage = function (target) {
                $scope.testingStorage = target;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/storage/test', {
                    target: target,
                    config: $scope.storage.config[target]
                }).then(function (resp) {
                    $scope.testingStorage = '';
                    $scope.savedBanner = (resp.data && resp.data.message) || 'Storage connection verified.';
                }, function (err) {
                    $scope.testingStorage = '';
                    $scope.errorBanner = (err.data && err.data.error) || 'Storage connection test failed.';
                });
            };

            $scope.applyStorageOffload = function () {
                $scope.applyingStorage = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/storage/apply', {
                    config: $scope.storage.config,
                    apply_compose: true
                }).then(function (resp) {
                    $scope.applyingStorage = false;
                    if (resp.data && resp.data.overview) {
                        $scope.storage = resp.data.overview;
                    }
                    $scope.savedBanner = 'Saved storage offload settings' +
                        (resp.data && resp.data.recreated ? ' and recreated PACS/Upload containers.' : ' (generated docker-compose.storage.yml).');
                }, function (err) {
                    $scope.applyingStorage = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to apply storage offload configuration.';
                });
            };

            $scope.applyFacilitySetup = function () {
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/pacs/apply-facility', $scope.facilitySetup).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Initialized Facility PACS (OpenMRS pacsquery, DCM4CHEE HL7 modality, and Radiology Order routing).';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to apply Facility PACS setup.';
                });
            };

            $scope.startAddMachine = function (preset) {
                $scope.newMachine = {
                    aet: (preset && preset.src_aet) || '',
                    hostname: '',
                    port: 104,
                    modality_type: (preset && preset.modality) || 'DX',
                    ae_desc: (preset && preset.station_name) ? (preset.modality + ' - ' + preset.station_name) : ''
                };
            };

            $scope.cancelAddMachine = function () {
                $scope.newMachine = null;
            };

            $scope.saveNewMachine = function () {
                if (!$scope.newMachine) {
                    return;
                }
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                var desc = ($scope.newMachine.modality_type ? '[' + $scope.newMachine.modality_type + '] ' : '') + ($scope.newMachine.ae_desc || $scope.newMachine.aet);
                $http.post(API_BASE + '/api/pacs/ae/save', {
                    aet: $scope.newMachine.aet,
                    hostname: $scope.newMachine.hostname,
                    port: $scope.newMachine.port,
                    ae_desc: desc
                }).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Registered PACS machine "' + $scope.newMachine.aet + '" in DCM4CHEE.';
                    $scope.newMachine = null;
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to register PACS machine.';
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
