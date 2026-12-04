'use strict';

angular.module('bahmni.emr.eapts')
    .controller('EaptsLogsController', ['$scope', 'eaptsConfigService', function ($scope, eaptsConfigService) {
        $scope.loading = true;
        $scope.logs = [];
        $scope.filter = 'all';

        var loadLogs = function () {
            $scope.loading = true;
            eaptsConfigService.getLogs($scope.filter).then(function (res) {
                $scope.logs = (res && res.logs) || [];
                $scope.loading = false;
            }).catch(function () {
                $scope.loading = false;
            });
        };

        $scope.setFilter = function (f) {
            $scope.filter = f;
            loadLogs();
        };

        $scope.refresh = function () {
            loadLogs();
        };

        $scope.clearLogs = function () {
            eaptsConfigService.clearLogs().then(function () {
                $scope.logs = [];
            });
        };

        $scope.triggerAddressSync = function () {
            eaptsConfigService.triggerAddressSync().then(function () {
                loadLogs();
            });
        };

        loadLogs();
    }]);
