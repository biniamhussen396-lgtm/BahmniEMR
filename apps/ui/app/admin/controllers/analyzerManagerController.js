'use strict';

angular.module('bahmni.admin')
    .controller('AnalyzerManagerController', ['$scope', '$http',
        function ($scope, $http) {
            var API_BASE = '/backup-api';

            $scope.loading = false;
            $scope.savingId = '';
            $scope.savedBanner = '';
            $scope.errorBanner = '';
            $scope.listeners = [];
            $scope.analyzers = [];
            $scope.selectedLogId = 'zybio';

            $scope.loadOverview = function () {
                $scope.loading = true;
                $scope.errorBanner = '';
                $http.get(API_BASE + '/api/analyzer-listeners/overview').then(function (resp) {
                    $scope.listeners = (resp.data && resp.data.listeners) || [];
                    $scope.analyzers = (resp.data && resp.data.analyzers) || [];
                    $scope.loading = false;
                }, function (err) {
                    $scope.loading = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to load analyzer listener configuration.';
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
                        $scope.listeners = resp.data.overview.listeners || [];
                        $scope.analyzers = resp.data.overview.analyzers || [];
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
                        $scope.listeners = resp.data.overview.listeners || [];
                        $scope.analyzers = resp.data.overview.analyzers || [];
                    }
                    $scope.savedBanner = listener.service + ' ' + action + ' completed.';
                }, function (err) {
                    $scope.savingId = '';
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to ' + action + ' service.';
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
