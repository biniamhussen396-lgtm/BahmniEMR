'use strict';

angular.module('bahmni.admin')
    .controller('AnalyzerManagerController', ['$scope', '$http',
        function ($scope, $http) {
            var API_BASE = '/backup-api';

            $scope.activeTab = 'listeners';
            $scope.loading = false;
            $scope.savingId = '';
            $scope.creating = false;
            $scope.applyingFacility = false;
            $scope.showCreateForm = false;
            $scope.savedBanner = '';
            $scope.errorBanner = '';
            $scope.listeners = [];
            $scope.analyzers = [];
            $scope.dropdownItems = [];
            $scope.editingAnalyzer = null;
            $scope.savingAnalyzer = false;
            $scope.editingDropdown = null;
            $scope.savingDropdown = false;
            $scope.testMappings = [];
            $scope.openelisTests = [];
            $scope.mappingFilterAnalyzerId = '';
            $scope.mappingSearch = '';
            $scope.editingMapping = null;
            $scope.savingMapping = false;
            $scope.copyMap = { source_analyzer_id: '', target_analyzer_id: '', overwrite: false };
            $scope.copyingMappings = false;
            $scope.selectedLogId = '';
            $scope.systemdAvailable = false;

            $scope.facility = {
                ip: '192.168.10.5',
                elis_port: 8052,
                end_point: 'https://192.168.10.5/openelis/addAnalyzerData',
                restart: true
            };

            $scope.newListener = {
                id: '',
                template_id: 'Zybio',
                config: {
                    host: '192.168.10.5',
                    port: 9091,
                    machine_ip: '192.168.10.10',
                    machine_port: 5100,
                    connection_retry_interval: 10,
                    machine_name: '',
                    elis_ip: '192.168.10.5',
                    elis_port: 8052,
                    end_point: 'https://192.168.10.5/openelis/addAnalyzerData',
                    log_level: 'INFO'
                }
            };

            var applyOverview = function (data) {
                $scope.listeners = ((data && data.listeners) || []).map(function (l) {
                    if (l && l.config) {
                        l.config.port = parseInt(l.config.port, 10) || 9090;
                        l.config.machine_port = parseInt(l.config.machine_port, 10) || 5100;
                        l.config.connection_retry_interval = parseInt(l.config.connection_retry_interval, 10) || 10;
                        l.config.elis_port = parseInt(l.config.elis_port, 10) || 8052;
                    }
                    return l;
                });
                $scope.analyzers = (data && data.analyzers) || [];
                $scope.dropdownItems = (data && data.dropdown_items) || [];
                $scope.systemdAvailable = !!(data && data.systemd_available);
                if ($scope.listeners.length) {
                    var exists = $scope.listeners.some(function (l) { return l.id === $scope.selectedLogId; });
                    if (!exists) {
                        $scope.selectedLogId = $scope.listeners[0].id;
                    }
                    var firstCfg = $scope.listeners[0].config || {};
                    if (firstCfg.elis_ip) {
                        $scope.facility.ip = firstCfg.elis_ip;
                        $scope.facility.elis_port = parseInt(firstCfg.elis_port, 10) || 8052;
                        $scope.facility.end_point = firstCfg.end_point || ('https://' + firstCfg.elis_ip + '/openelis/addAnalyzerData');
                    }
                }
            };

            $scope.onFacilityIpChange = function () {
                if ($scope.facility.ip) {
                    $scope.facility.end_point = 'https://' + $scope.facility.ip.trim() + '/openelis/addAnalyzerData';
                }
            };

            $scope.getTemplateMode = function () {
                for (var i = 0; i < $scope.listeners.length; i++) {
                    if ($scope.listeners[i].id === $scope.newListener.template_id) {
                        return $scope.listeners[i].mode;
                    }
                }
                return 'server';
            };

            $scope.openCreateForm = function () {
                $scope.showCreateForm = !$scope.showCreateForm;
                if ($scope.showCreateForm) {
                    if ($scope.listeners.length && !$scope.listeners.some(function (l) { return l.id === $scope.newListener.template_id; })) {
                        $scope.newListener.template_id = $scope.listeners[0].id;
                    }
                    $scope.newListener.config.host = $scope.facility.ip;
                    $scope.newListener.config.elis_ip = $scope.facility.ip;
                    $scope.newListener.config.elis_port = $scope.facility.elis_port;
                    $scope.newListener.config.end_point = $scope.facility.end_point;
                }
            };

            $scope.loadOverview = function () {
                $scope.loading = true;
                $scope.errorBanner = '';
                $http.get(API_BASE + '/api/analyzer-listeners/overview').then(function (resp) {
                    applyOverview(resp.data);
                    $scope.activeTab = 'listeners';
            $scope.loading = false;
                }, function (err) {
                    $scope.activeTab = 'listeners';
            $scope.loading = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to load analyzer listener configuration.';
                });
            };

            $scope.applyFacilityToAll = function () {
                $scope.applyingFacility = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/apply-facility', {
                    facility_ip: $scope.facility.ip,
                    elis_port: $scope.facility.elis_port,
                    end_point: $scope.facility.end_point,
                    restart: $scope.facility.restart
                }).then(function (resp) {
                    $scope.applyingFacility = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    var count = (resp.data && resp.data.updated && resp.data.updated.length) || 0;
                    $scope.savedBanner = 'Applied facility configuration (' + $scope.facility.ip + ') to ' + count + ' listener(s).';
                }, function (err) {
                    $scope.applyingFacility = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to apply facility configuration.';
                });
            };

            $scope.createListener = function () {
                $scope.creating = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/create', $scope.newListener).then(function (resp) {
                    $scope.creating = false;
                    $scope.showCreateForm = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    var createdId = (resp.data && resp.data.id) || $scope.newListener.id;
                    $scope.selectedLogId = createdId;
                    $scope.newListener.id = '';
                    $scope.newListener.config.machine_name = '';
                    $scope.savedBanner = 'Created analyzer listener "' + createdId + '"' +
                        (resp.data && resp.data.systemd_installed ? ' and started systemd service.' : ' (ready for deployment).');
                }, function (err) {
                    $scope.creating = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to create analyzer listener.';
                });
            };

            $scope.saveConfig = function (listener, restartAfter) {
                $scope.savingId = listener.id;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/config', {
                    id: listener.id,
                    config: listener.config,
                    restart: restartAfter !== false
                }).then(function (resp) {
                    $scope.savingId = '';
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = listener.name + ' configuration saved' + (resp.data && resp.data.restarted ? ' and service restarted.' : '.');
                }, function (err) {
                    $scope.savingId = '';
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save configuration.';
                });
            };

            $scope.controlService = function (listener, action) {
                $scope.savingId = listener.id;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/service', {
                    id: listener.id,
                    action: action
                }).then(function (resp) {
                    $scope.savingId = '';
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = listener.service + ' ' + action + ' completed.';
                }, function (err) {
                    $scope.savingId = '';
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to ' + action + ' service.';
                });
            };

            $scope.deleteListener = function (listener) {
                if (!window.confirm('Delete custom listener "' + listener.id + '" and remove its service?')) {
                    return;
                }
                $scope.savingId = listener.id;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/delete', {
                    id: listener.id
                }).then(function (resp) {
                    $scope.savingId = '';
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Deleted listener "' + listener.id + '".';
                }, function (err) {
                    $scope.savingId = '';
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to delete listener.';
                });
            };

            $scope.startAddAnalyzer = function () {
                $scope.editingAnalyzer = {
                    id: '',
                    name: '',
                    machine_id: '',
                    description: '',
                    analyzer_type: '',
                    location: '',
                    is_active: true
                };
            };

            $scope.startEditAnalyzer = function (analyzer) {
                $scope.editingAnalyzer = angular.copy(analyzer);
            };

            $scope.cancelEditAnalyzer = function () {
                $scope.editingAnalyzer = null;
            };

            $scope.saveAnalyzer = function () {
                if (!$scope.editingAnalyzer) {
                    return;
                }
                $scope.savingAnalyzer = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/analyzer/save', $scope.editingAnalyzer).then(function (resp) {
                    $scope.savingAnalyzer = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Saved OpenELIS analyzer "' + $scope.editingAnalyzer.name + '".';
                    $scope.editingAnalyzer = null;
                }, function (err) {
                    $scope.savingAnalyzer = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save OpenELIS analyzer.';
                });
            };

            $scope.startAddDropdown = function () {
                $scope.editingDropdown = {
                    id: '',
                    label: '',
                    element_id: '',
                    action_url: '/AnalyzerResults.do?type=',
                    display_key: 'banner.menu.results.',
                    presentation_order: 10,
                    restart_openelis: false
                };
            };

            $scope.startEditDropdown = function (item) {
                $scope.editingDropdown = angular.extend({ restart_openelis: false }, angular.copy(item));
            };

            $scope.cancelEditDropdown = function () {
                $scope.editingDropdown = null;
            };

            $scope.saveDropdown = function () {
                if (!$scope.editingDropdown) {
                    return;
                }
                $scope.savingDropdown = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/dropdown/save', $scope.editingDropdown).then(function (resp) {
                    $scope.savingDropdown = false;
                    if (resp.data && resp.data.overview) {
                        applyOverview(resp.data.overview);
                    }
                    $scope.savedBanner = 'Saved OpenELIS dropdown "' + $scope.editingDropdown.label + '"' +
                        (resp.data && resp.data.restarted_openelis ? ' and restarted OpenELIS.' : '.');
                    $scope.editingDropdown = null;
                }, function (err) {
                    $scope.savingDropdown = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save OpenELIS dropdown item.';
                });
            };

            $scope.switchTab = function (tab) {
                $scope.activeTab = tab;
                if (tab === 'mappings' && !$scope.testMappings.length) {
                    $scope.loadTestMappings();
                }
            };

            $scope.loadTestMappings = function () {
                $scope.loading = true;
                $http.get(API_BASE + '/api/analyzer-listeners/test-mappings').then(function (resp) {
                    $scope.testMappings = (resp.data && resp.data.mappings) || [];
                    $scope.openelisTests = (resp.data && resp.data.tests) || [];
                    if (resp.data && resp.data.analyzers) {
                        $scope.analyzers = resp.data.analyzers;
                    }
                    $scope.loading = false;
                }, function (err) {
                    $scope.loading = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to load analyzer test mappings.';
                });
            };

            $scope.filteredMappings = function () {
                var q = ($scope.mappingSearch || '').toLowerCase();
                var aid = $scope.mappingFilterAnalyzerId || '';
                return $scope.testMappings.filter(function (m) {
                    if (aid && String(m.analyzer_id) !== String(aid)) {
                        return false;
                    }
                    if (!q) {
                        return true;
                    }
                    return (m.analyzer_name || '').toLowerCase().indexOf(q) !== -1 ||
                        (m.analyzer_test_name || '').toLowerCase().indexOf(q) !== -1 ||
                        (m.test_name || '').toLowerCase().indexOf(q) !== -1;
                });
            };

            $scope.startAddMapping = function () {
                var defaultAid = $scope.mappingFilterAnalyzerId || ($scope.analyzers[0] ? $scope.analyzers[0].id : '');
                $scope.editingMapping = {
                    analyzer_id: String(defaultAid),
                    analyzer_test_name: '',
                    original_analyzer_test_name: '',
                    test_id: '',
                    test_name: ''
                };
            };

            $scope.startEditMapping = function (m) {
                $scope.editingMapping = {
                    analyzer_id: String(m.analyzer_id),
                    analyzer_test_name: m.analyzer_test_name,
                    original_analyzer_test_name: m.analyzer_test_name,
                    test_id: String(m.test_id),
                    test_name: m.test_name
                };
            };

            $scope.cancelEditMapping = function () {
                $scope.editingMapping = null;
            };

            $scope.syncTestIdFromName = function () {
                if (!$scope.editingMapping) {
                    return;
                }
                var typed = ($scope.editingMapping.test_name || '').trim();
                for (var i = 0; i < $scope.openelisTests.length; i++) {
                    if ($scope.openelisTests[i].name === typed) {
                        $scope.editingMapping.test_id = String($scope.openelisTests[i].id);
                        return;
                    }
                }
            };

            $scope.saveMapping = function () {
                if (!$scope.editingMapping) {
                    return;
                }
                $scope.syncTestIdFromName();
                if (!$scope.editingMapping.test_id) {
                    $scope.errorBanner = 'Please select a valid OpenELIS test from the list.';
                    return;
                }
                $scope.savingMapping = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/test-mappings/save', $scope.editingMapping).then(function (resp) {
                    $scope.savingMapping = false;
                    if (resp.data && resp.data.mappings) {
                        $scope.testMappings = resp.data.mappings;
                    }
                    $scope.savedBanner = 'Saved test mapping "' + $scope.editingMapping.analyzer_test_name + '".';
                    $scope.editingMapping = null;
                }, function (err) {
                    $scope.savingMapping = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save test mapping.';
                });
            };

            $scope.deleteMapping = function (m) {
                if (!window.confirm('Delete mapping "' + m.analyzer_test_name + '" for ' + m.analyzer_name + '?')) {
                    return;
                }
                $scope.savingMapping = true;
                $http.post(API_BASE + '/api/analyzer-listeners/test-mappings/delete', {
                    analyzer_id: m.analyzer_id,
                    analyzer_test_name: m.analyzer_test_name
                }).then(function (resp) {
                    $scope.savingMapping = false;
                    if (resp.data && resp.data.mappings) {
                        $scope.testMappings = resp.data.mappings;
                    }
                    $scope.savedBanner = 'Deleted mapping "' + m.analyzer_test_name + '".';
                }, function (err) {
                    $scope.savingMapping = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to delete test mapping.';
                });
            };

            $scope.copyMappings = function () {
                $scope.copyingMappings = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/analyzer-listeners/test-mappings/copy', $scope.copyMap).then(function (resp) {
                    $scope.copyingMappings = false;
                    if (resp.data && resp.data.mappings) {
                        $scope.testMappings = resp.data.mappings;
                    }
                    $scope.savedBanner = 'Copied test mappings to target analyzer.';
                }, function (err) {
                    $scope.copyingMappings = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to copy test mappings.';
                });
            };

            $scope.getSelectedListener = function () {
                for (var i = 0; i < $scope.listeners.length; i++) {
                    if ($scope.listeners[i].id === $scope.selectedLogId) {
                        return $scope.listeners[i];
                    }
                }
                return $scope.listeners[0] || null;
            };

            $scope.loadOverview();
        }]);
