'use strict';

angular.module('admin', ['httpErrorInterceptor', 'bahmni.admin', 'bahmni.common.routeErrorHandler', 'ngSanitize',
    'bahmni.common.uiHelper', 'bahmni.common.config', 'bahmni.common.orders', 'bahmni.common.i18n', 'pascalprecht.translate',
    'ngCookies', 'angularFileUpload', 'bahmni.common.services', 'bahmni.common.ethiopianDateSelector']);
angular.module('admin')
    .config(['$stateProvider', '$httpProvider', '$urlRouterProvider', '$compileProvider', '$bahmniTranslateProvider',
        function ($stateProvider, $httpProvider, $urlRouterProvider, $compileProvider, $bahmniTranslateProvider) {
            $urlRouterProvider.otherwise('/dashboard');
            $stateProvider.state('admin', {
                abstract: true,
                template: '<ui-view/>',
                resolve: {
                    initialize: 'initialization'
                }
            }).state('admin.dashboard', {
                url: '/dashboard',
                templateUrl: 'views/adminDashboard.html',
                controller: 'AdminDashboardController',
                data: {
                    backLinks: [{label: "Home", accessKey: "h", url: "../home/", icon: "fa-home"}],
                    extensionPointId: 'org.bahmni.admin.dashboard'
                }
            }).state('admin.csv', {
                url: '/csv',
                templateUrl: 'views/csvupload.html',
                controller: 'CSVUploadController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.csvExport', {
                url: '/csvExport',
                templateUrl: 'views/csvexport.html',
                controller: 'CSVExportController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.orderSetDashboard', {
                url: '/ordersetdashboard',
                templateUrl: 'views/orderSetDashboard.html',
                controller: 'OrderSetDashboardController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.orderSet', {
                url: '/orderset/:orderSetUuid',
                templateUrl: 'views/orderSet.html',
                data: {
                    backLinks: [{label: "Home", state: "admin.orderSetDashboard", icon: "fa-users"}]
                }
            }).state('admin.auditLog', {
                url: '/auditLog',
                templateUrl: 'views/auditLog.html',
                controller: 'auditLogController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.fhirExport', {
                url: '/fhirExport',
                templateUrl: 'views/fhirExport.html',
                controller: 'FHIRExportController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.backupRestore', {
                url: '/backupRestore',
                templateUrl: 'views/backupRestore.html',
                controller: 'BackupRestoreController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.branding', {
                url: '/branding',
                templateUrl: 'views/branding.html',
                controller: 'BrandingController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
                        }).state('admin.paymentAddressManager', {
                url: '/paymentAddressManager',
                templateUrl: 'views/paymentAddressManager.html?v=1.0',
                controller: 'PaymentAddressManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
}).state('admin.paymentConfig', {
                url: '/paymentConfig',
                templateUrl: 'views/paymentConfig.html',
                controller: 'PaymentConfigController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.erTriageConfig', {
                url: '/erTriageConfig',
                templateUrl: 'views/erTriageConfig.html?v=1.2',
                controller: 'ErTriageConfigController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.locationVisitMapping', {
                url: '/locationVisitMapping',
                templateUrl: 'views/locationVisitMapping.html?v=1.0',
                controller: 'LocationVisitMappingController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.dashboardConfig', {
                url: '/dashboardConfig',
                templateUrl: 'views/dashboardConfig.html?v=1.0',
                controller: 'DashboardConfigController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.obsFormManager', {
                url: '/obsFormManager',
                templateUrl: 'views/obsFormManager.html?v=1.6',
                controller: 'ObsFormManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.orderablesManager', {
                url: '/orderablesManager',
                templateUrl: 'views/orderablesManager.html?v=20261121d',
                controller: 'OrderablesManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.drugManagement', {
                url: '/drugManagement',
                templateUrl: 'views/drugManagement.html?v=2.0',
                controller: 'DrugManagementController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.diagnosisManagement', {
                url: '/diagnosisManagement',
                templateUrl: 'views/diagnosisManagement.html?v=2.0',
                controller: 'DiagnosisManagementController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.mainDiagnosisConfig', {
                url: '/mainDiagnosisConfig',
                templateUrl: 'views/mainDiagnosisConfig.html?v=1.0',
                controller: 'MainDiagnosisConfigController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.medicationConfig', {
                url: '/medicationConfig',
                templateUrl: 'views/medicationConfig.html?v=1.0',
                controller: 'MedicationConfigController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.roleAppManager', {
                url: '/roleAppManager',
                templateUrl: 'views/roleAppManager.html?v=2.3',
                controller: 'RoleAppManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.reportManager', {
                url: '/reportManager',
                templateUrl: 'views/reportManager.html?v=1.1',
                controller: 'ReportManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.labSyncManager', {
                url: '/labSyncManager',
                templateUrl: 'views/labSyncManager.html?v=1.0',
                controller: 'LabSyncManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.odooSyncManager', {
                url: '/odooSyncManager',
                templateUrl: 'views/odooSyncManager.html?v=1.0',
                controller: 'OdooSyncManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.autoCloseVisits', {
                url: '/autoCloseVisits',
                templateUrl: 'views/autoCloseVisits.html?v=1.1',
                controller: 'AutoCloseVisitsController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.analyzerManager', {
                url: '/analyzerManager',
                templateUrl: 'views/analyzerManager.html?v=1.4',
                controller: 'AnalyzerManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.pacsManager', {
                url: '/pacsManager',
                templateUrl: 'views/pacsManager.html?v=1.3',
                controller: 'PacsManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.registrationManager', {
                url: '/registrationManager',
                templateUrl: 'views/registrationManager.html?v=1.1',
                controller: 'RegistrationManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.daguManager', {
                url: '/daguManager',
                templateUrl: 'views/daguManager.html?v=1.0',
                controller: 'DaguManagerController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            }).state('admin.admissionStatus', {
                url: '/admissionStatus',
                templateUrl: 'views/admissionStatus.html?v=1.5',
                controller: 'AdmissionStatusController',
                data: {
                    backLinks: [{label: "Home", state: "admin.dashboard", icon: "fa-home"}]
                }
            });
            $httpProvider.defaults.headers.common['Disable-WWW-Authenticate'] = true;
            $bahmniTranslateProvider.init({app: 'admin', shouldMerge: true});
        }
    ]).run(['$rootScope', '$templateCache', '$window', function ($rootScope, $templateCache, $window) {
        moment.locale($window.localStorage["NG_TRANSLATE_LANG_KEY"] || "en");
        // Disable caching view template partials
        $rootScope.$on('$viewContentLoaded', $templateCache.removeAll);
    }]);
