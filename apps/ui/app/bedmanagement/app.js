'use strict';

angular.module('ipd', ['bahmni.common.patient', 'bahmni.common.patientSearch', 'bahmni.common.uiHelper', 'bahmni.common.conceptSet', 'authentication', 'bahmni.common.appFramework',
    'httpErrorInterceptor', 'bahmni.ipd', 'bahmni.common.domain', 'bahmni.common.config', 'ui.router', 'bahmni.common.util', 'bahmni.common.routeErrorHandler', 'bahmni.common.i18n',
    'bahmni.common.displaycontrol.dashboard', 'bahmni.common.displaycontrol.observation', 'bahmni.common.displaycontrol.disposition', 'bahmni.common.displaycontrol.admissiondetails', 'bahmni.common.displaycontrol.custom',
    'bahmni.common.obs', 'bahmni.common.displaycontrol.patientprofile', 'bahmni.common.displaycontrol.diagnosis', 'bahmni.common.displaycontrol.obsVsObsFlowSheet', 'RecursionHelper', 'ngSanitize', 'bahmni.common.uiHelper', 'bahmni.common.displaycontrol.navigationlinks', 'pascalprecht.translate',
    'bahmni.common.displaycontrol.dashboard', 'ngCookies', 'ngDialog', 'angularFileUpload', 'monospaced.elastic', 'bahmni.common.ethiopianDateSelector']);
angular.module('ipd').config(['$stateProvider', '$httpProvider', '$urlRouterProvider', '$bahmniTranslateProvider', '$compileProvider',
    function ($stateProvider, $httpProvider, $urlRouterProvider, $bahmniTranslateProvider, $compileProvider) {
        $urlRouterProvider.otherwise('/home');

        var homeBackLink = {type: "link", name: "Home", value: "../home/", accessKey: "h", icon: "fa-home"};
        var admitLink = {type: "state", name: "ADMIT_HOME_KEY", value: "home", accessKey: "a"};
        var bedManagementLink = {type: "state", name: "BED_MANAGEMENT_KEY", value: "bedManagement", accessKey: "b"};
        var admissionRegisterLink = {type: "state", name: "ADMISSION_REGISTER_KEY", value: "admissionRegister", accessKey: "m"};
        var referralManagementLink = {type: "state", name: "REFERRAL_MANAGEMENT_KEY", value: "referralManagement", accessKey: "r"};
        var navigationLinks = [admitLink, bedManagementLink, admissionRegisterLink, referralManagementLink];

        // @if DEBUG='production'
        $compileProvider.debugInfoEnabled(false);
        // @endif

        // @if DEBUG='development'
        $compileProvider.debugInfoEnabled(true);
        // @endif

        $stateProvider
            .state('home', {
                url: '/home',
                data: {
                    homeBackLink: homeBackLink,
                    navigationLinks: navigationLinks
                },
                views: {
                    'content': {
                        templateUrl: 'views/home.html',
                        controller: function ($scope, appService, $state) {
                            $scope.goToCareView = function () {
                                $state.go('careViewDashboard');
                            };
                            $scope.isBedManagementEnabled = appService.getAppDescriptor().getConfig("isBedManagementEnabled").value;
                            $scope.enableIPDFeature = appService.getAppDescriptor().getConfigValue('enableIPDFeature');
                        }
                    },
                    'additional-header': {
                        templateUrl: ' views/header.html',
                        controller: 'HeaderController'
                    }
                },
                resolve: {
                    initialization: 'initialization'
                }
            })
            .state('bedManagement', {
                url: '/bedManagement',
                data: {
                    homeBackLink: homeBackLink,
                    navigationLinks: navigationLinks
                },
                params: {
                    dashboardCachebuster: null,
                    context: null
                },
                views: {
                    'content': {
                        templateUrl: 'views/bedManagement.html?v=3.4',
                        controller: 'BedManagementController'
                    },
                    'additional-header': {
                        templateUrl: 'views/header.html',
                        controller: 'HeaderController'
                    }
                },
                resolve: {
                    initialization: 'initialization',
                    init: function ($rootScope) {
                        $rootScope.patient = undefined;
                        $rootScope.bedDetails = undefined;
                    }
                }
            })
            .state('bedManagement.bed', {
                url: '/bed/:bedId',
                templateUrl: 'views/bedManagement.html?v=3.4',
                controller: 'BedManagementController',
                params: {
                    dashboardCachebuster: null,
                    context: null
                },
                resolve: {
                    bedResolution: function ($stateParams, bedInitialization, patientInitialization) {
                        return bedInitialization($stateParams.bedId).then(function (response) {
                            if (response.patients.length) {
                                return patientInitialization(response.patients[0].uuid);
                            }
                        });
                    }
                }
            })
            .state('bedManagement.patient', {
                url: '/patient/:patientUuid',
                templateUrl: 'views/bedManagement.html?v=3.4',
                controller: 'BedManagementController',
                resolve: {
                    patientResolution: function ($stateParams, bedInitialization, patientInitialization) {
                        return patientInitialization($stateParams.patientUuid).then(function () {
                            return bedInitialization(undefined, $stateParams.patientUuid);
                        });
                    }
                }
            }).state('dashboard', {
                url: '/patient/:patientUuid/visit/:visitUuid/dashboard',
                data: {
                    homeBackLink: homeBackLink,
                    navigationLinks: navigationLinks
                },
                views: {
                    'content': {
                        templateUrl: 'views/dashboard.html',
                        controller: 'AdtController'
                    },
                    'additional-header': {
                        templateUrl: ' views/header.html',
                        controller: 'HeaderController'
                    }
                },
                resolve: {
                    initialization: 'initialization',
                    patientResolution: function ($stateParams, bedInitialization, patientInitialization) {
                        return patientInitialization($stateParams.patientUuid).then(function () {
                            return bedInitialization(undefined, $stateParams.patientUuid);
                        });
                    }
                }
            }).state('referFormPrint', {
                url: '/referFormPrint/:patientUuid?visitUuid&providerName&location&physicianName&approvedBy&approvedSpecialty&approvalMethod&approvalDateTime&approvalNotes&patientName&identifier&age&sex&woreda&kebele&referredTo&department&diagnosis&patientCondition&reasonForReferral&needAmbulance&needEscorting&referDate',
                params: {
                    visitUuid: null,
                    providerName: null,
                    location: null,
                    physicianName: null,
                    approvedBy: null,
                    approvedSpecialty: null,
                    approvalMethod: null,
                    approvalDateTime: null,
                    approvalNotes: null,
                    patientName: null,
                    identifier: null,
                    age: null,
                    sex: null,
                    woreda: null,
                    kebele: null,
                    referredTo: null,
                    department: null,
                    diagnosis: null,
                    patientCondition: null,
                    reasonForReferral: null,
                    needAmbulance: null,
                    needEscorting: null,
                    referDate: null
                },
                data: {
                    homeBackLink: homeBackLink,
                    navigationLinks: navigationLinks
                },
                views: {
                    'content': {
                        templateUrl: 'views/referFormPrint.html?v=2.9',
                        controller: 'ReferFormPrintController'
                    },
                    'additional-header': {
                        templateUrl: 'views/header.html',
                        controller: 'HeaderController'
                    }
                },
                resolve: {
                    initialization: 'initialization'
                }
            }).state('referralManagement', {
                url: '/referralManagement',
                data: {
                    homeBackLink: homeBackLink,
                    navigationLinks: navigationLinks
                },
                views: {
                    'content': {
                        templateUrl: 'views/referralManagement.html?v=3.2',
                        controller: 'ReferralManagementController'
                    },
                    'additional-header': {
                        templateUrl: 'views/header.html',
                        controller: 'HeaderController'
                    }
                },
                resolve: {
                    initialization: 'initialization'
                }
            }).state('admissionRegister', {
                url: '/admissionRegister',
                data: {
                    homeBackLink: homeBackLink,
                    navigationLinks: navigationLinks
                },
                views: {
                    'content': {
                        templateUrl: 'views/admissionRegister.html?v=3.5',
                        controller: 'AdmissionRegisterController'
                    },
                    'additional-header': {
                        templateUrl: 'views/header.html',
                        controller: 'HeaderController'
                    }
                },
                resolve: {
                    initialization: 'initialization'
                }
            }).state('careViewDashboard', {
                url: '/home/careViewDashboard',
                views: {
                    'content': {
                        template: '<mfe-ipd-care-view-dashboard style="display: block;width: 100vw;margin-left: calc(50% - 50vw);" host-data="hostData" host-api="hostApi"></mfe-ipd-care-view-dashboard>',
                        controller: 'CareViewController'
                    }
                },
                resolve: {
                    initialization: 'initialization'
                }
            });

        $bahmniTranslateProvider.init({app: 'ipd', shouldMerge: true});
    }]);
