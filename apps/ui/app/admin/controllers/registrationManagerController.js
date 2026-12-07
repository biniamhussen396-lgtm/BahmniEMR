'use strict';

angular.module('bahmni.admin')
    .controller('RegistrationManagerController', ['$scope', '$http',
        function ($scope, $http) {
            var API_BASE = '/backup-api';

            $scope.activeTab = 'attributes';
            $scope.loading = false;
            $scope.saving = false;
            $scope.savedBanner = '';
            $scope.errorBanner = '';
            $scope.attrSearch = '';
            $scope.showRetired = false;

            $scope.config = {};
            $scope.attributeTypes = [];
            $scope.visitTypes = [];
            $scope.attributeRows = [];
            $scope.sectionKeys = [];
            $scope.sectionAttrTexts = {};
            $scope.validationRows = [];
            $scope.editingRule = null;
            $scope.editingValidation = null;
            $scope.newSection = { key: '', title: '', attributesText: '' };
            $scope.showAddSection = false;
            $scope.femaleOnlyVisitText = '';

            var toSet = function (arr) {
                var m = {};
                (arr || []).forEach(function (v) { if (v) m[v] = true; });
                return m;
            };

            var rebuildViews = function () {
                var c = $scope.config;
                var pi = c.patientInformation || {};
                var hiddenSet = toSet((pi.hidden && pi.hidden.attributes) || []);
                var mandSet = toSet(c.mandatoryPersonAttributes);
                var condMandSet = toSet(c.ConditionallyMandatoryPersonAttributes);
                var autoSet = toSet(c.autoCompleteFields);
                var ageBelow5Set = toSet(c.attributesNotForAgeBelow5);
                var age5to10Set = toSet(c.attributesNotForAgeBetween10And5);
                var ancSet = toSet(c.ancSpecificAttributes);
                var fpSet = toSet(c.fpSpecificAttributes);
                var defaults = pi.defaults || {};

                var seen = {};
                var rows = [];
                ($scope.attributeTypes || []).forEach(function (at) {
                    if (seen[at.name]) return;
                    seen[at.name] = true;
                    rows.push({
                        name: at.name,
                        format: at.format,
                        retired: at.retired,
                        hidden: !!hiddenSet[at.name],
                        mandatory: !!mandSet[at.name],
                        condMandatory: !!condMandSet[at.name],
                        autoComplete: !!autoSet[at.name],
                        notBelow5: !!ageBelow5Set[at.name],
                        not5to10: !!age5to10Set[at.name],
                        ancOnly: !!ancSet[at.name],
                        fpOnly: !!fpSet[at.name],
                        defaultValue: defaults[at.name] !== undefined ? String(defaults[at.name]) : ''
                    });
                });

                // Include any config-only attribute names not in DB list
                [].concat(
                    (pi.hidden && pi.hidden.attributes) || [],
                    c.mandatoryPersonAttributes || [],
                    c.ConditionallyMandatoryPersonAttributes || [],
                    c.autoCompleteFields || [],
                    Object.keys(defaults)
                ).forEach(function (name) {
                    if (!name || seen[name]) return;
                    seen[name] = true;
                    rows.push({
                        name: name,
                        format: 'Config/Built-in',
                        retired: false,
                        hidden: !!hiddenSet[name],
                        mandatory: !!mandSet[name],
                        condMandatory: !!condMandSet[name],
                        autoComplete: !!autoSet[name],
                        notBelow5: !!ageBelow5Set[name],
                        not5to10: !!age5to10Set[name],
                        ancOnly: !!ancSet[name],
                        fpOnly: !!fpSet[name],
                        defaultValue: defaults[name] !== undefined ? String(defaults[name]) : ''
                    });
                });
                $scope.attributeRows = rows;

                // Patient Information Sections (exclude 'hidden' and 'defaults')
                $scope.sectionKeys = Object.keys(pi).filter(function (k) {
                    return k !== 'hidden' && k !== 'defaults' && pi[k] && typeof pi[k] === 'object';
                });
                $scope.sectionAttrTexts = {};
                $scope.sectionKeys.forEach(function (k) {
                    $scope.sectionAttrTexts[k] = (pi[k].attributes || []).join(', ');
                });

                // Field Validation rows
                var fv = c.fieldValidation || {};
                $scope.validationRows = Object.keys(fv).map(function (k) {
                    return {
                        field: k,
                        pattern: (fv[k] && fv[k].pattern) || '',
                        errorMessage: (fv[k] && fv[k].errorMessage) || ''
                    };
                });

                $scope.femaleOnlyVisitText = (c.femaleOnlyVisitType || []).join(', ');
            };

            var syncRowsToConfig = function () {
                var c = $scope.config;
                c.patientInformation = c.patientInformation || {};
                c.patientInformation.hidden = c.patientInformation.hidden || {};

                var hidden = [], mand = [], condMand = [], auto = [], below5 = [], b5to10 = [], anc = [], fp = [];
                var defaults = {};

                $scope.attributeRows.forEach(function (r) {
                    if (r.hidden) hidden.push(r.name);
                    if (r.mandatory) mand.push(r.name);
                    if (r.condMandatory) condMand.push(r.name);
                    if (r.autoComplete) auto.push(r.name);
                    if (r.notBelow5) below5.push(r.name);
                    if (r.not5to10) b5to10.push(r.name);
                    if (r.ancOnly) anc.push(r.name);
                    if (r.fpOnly) fp.push(r.name);
                    if (r.defaultValue !== '' && r.defaultValue !== null && r.defaultValue !== undefined) {
                        var num = Number(r.defaultValue);
                        defaults[r.name] = (!isNaN(num) && String(num) === String(r.defaultValue).trim()) ? num : r.defaultValue;
                    }
                });

                c.patientInformation.hidden.attributes = hidden;
                c.patientInformation.defaults = defaults;
                c.mandatoryPersonAttributes = mand;
                c.ConditionallyMandatoryPersonAttributes = condMand;
                c.autoCompleteFields = auto;
                c.attributesNotForAgeBelow5 = below5;
                c.attributesNotForAgeBetween10And5 = b5to10;
                c.ancSpecificAttributes = anc;
                c.fpSpecificAttributes = fp;
                c.femaleOnlyVisitType = ($scope.femaleOnlyVisitText || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
                $scope.sectionKeys.forEach(function (k) {
                    if (c.patientInformation[k]) {
                        c.patientInformation[k].attributes = ($scope.sectionAttrTexts[k] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
                    }
                });
            };

            $scope.loadOverview = function () {
                $scope.loading = true;
                $scope.errorBanner = '';
                $http.get(API_BASE + '/api/registration-manager/overview').then(function (resp) {
                    $scope.config = (resp.data && resp.data.config) || {};
                    $scope.attributeTypes = (resp.data && resp.data.attribute_types) || [];
                    $scope.visitTypes = (resp.data && resp.data.visit_types) || [];
                    rebuildViews();
                    $scope.loading = false;
                }, function (err) {
                    $scope.loading = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to load registration configuration.';
                });
            };

            $scope.saveAll = function (msg) {
                syncRowsToConfig();
                $scope.saving = true;
                $scope.savedBanner = '';
                $scope.errorBanner = '';
                $http.post(API_BASE + '/api/registration-manager/save', { config: $scope.config }).then(function (resp) {
                    $scope.saving = false;
                    if (resp.data && resp.data.overview) {
                        $scope.config = resp.data.overview.config || $scope.config;
                        rebuildViews();
                    }
                    $scope.savedBanner = msg || 'Saved registration page configuration to registration/app.json.';
                }, function (err) {
                    $scope.saving = false;
                    $scope.errorBanner = (err.data && err.data.error) || 'Failed to save registration configuration.';
                });
            };

            $scope.filteredAttributeRows = function () {
                var q = ($scope.attrSearch || '').toLowerCase();
                return $scope.attributeRows.filter(function (r) {
                    if (!$scope.showRetired && r.retired) return false;
                    if (!q) return true;
                    return (r.name || '').toLowerCase().indexOf(q) !== -1 || (r.format || '').toLowerCase().indexOf(q) !== -1;
                });
            };

            $scope.getSectionAttrText = function (key) {
                var sec = ($scope.config.patientInformation && $scope.config.patientInformation[key]) || {};
                return (sec.attributes || []).join(', ');
            };
            $scope.setSectionAttrText = function (key, text) {
                if ($scope.config.patientInformation && $scope.config.patientInformation[key]) {
                    $scope.config.patientInformation[key].attributes = (text || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
                }
            };
            $scope.deleteSection = function (key) {
                if (!window.confirm('Delete section "' + key + '" from patientInformation?')) return;
                delete $scope.config.patientInformation[key];
                rebuildViews();
            };
            $scope.addSection = function () {
                var k = ($scope.newSection.key || '').trim();
                if (!k) return;
                $scope.config.patientInformation = $scope.config.patientInformation || {};
                $scope.config.patientInformation[k] = {
                    title: ($scope.newSection.title || k).trim(),
                    attributes: ($scope.newSection.attributesText || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean)
                };
                $scope.newSection = { key: '', title: '', attributesText: '' };
                $scope.showAddSection = false;
                rebuildViews();
            };

            // Conditional / Skip Logic Rules (filterPersonAttributes.logics)
            $scope.startAddRule = function () {
                $scope.editingRule = {
                    index: -1,
                    trigger: 'PaymentMethod',
                    valuesText: '',
                    action: 'show',
                    dependent: '',
                    defaultTriggerText: '',
                    defaultValText: 'N/A',
                    defaultConceptUuid: '8cf89033-94c2-4c03-b454-bc6ff20b1b4b'
                };
            };
            $scope.startEditRule = function (rule, idx) {
                $scope.editingRule = {
                    index: idx,
                    trigger: rule.trigger || '',
                    valuesText: (rule.values || []).join(', '),
                    action: rule.action || 'show',
                    dependent: rule.dependent || '',
                    defaultTriggerText: (rule.defaultTriggerValue || []).join(', '),
                    defaultValText: (rule.defaultValue && rule.defaultValue.value) || '',
                    defaultConceptUuid: (rule.defaultValue && rule.defaultValue.conceptUuid) || ''
                };
            };
            $scope.cancelEditRule = function () { $scope.editingRule = null; };
            $scope.saveRule = function () {
                var r = $scope.editingRule;
                if (!r || !r.trigger || !r.dependent) return;
                var obj = {
                    trigger: r.trigger.trim(),
                    values: (r.valuesText || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean),
                    action: r.action || 'show',
                    dependent: r.dependent.trim()
                };
                var defTrig = (r.defaultTriggerText || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
                if (defTrig.length) obj.defaultTriggerValue = defTrig;
                if (r.defaultValText) {
                    obj.defaultValue = {
                        conceptUuid: (r.defaultConceptUuid || '').trim(),
                        value: r.defaultValText.trim()
                    };
                }
                $scope.config.filterPersonAttributes = $scope.config.filterPersonAttributes || { logics: [] };
                $scope.config.filterPersonAttributes.logics = $scope.config.filterPersonAttributes.logics || [];
                if (r.index >= 0) {
                    $scope.config.filterPersonAttributes.logics[r.index] = obj;
                } else {
                    $scope.config.filterPersonAttributes.logics.push(obj);
                }
                $scope.editingRule = null;
                $scope.saveAll('Saved conditional registration rule.');
            };
            $scope.deleteRule = function (idx) {
                if (!window.confirm('Delete this conditional registration rule?')) return;
                $scope.config.filterPersonAttributes.logics.splice(idx, 1);
                $scope.saveAll('Deleted conditional registration rule.');
            };

            // Field Validation Rules
            $scope.startAddValidation = function () {
                $scope.editingValidation = { originalField: '', field: '', pattern: '', errorMessage: '' };
            };
            $scope.startEditValidation = function (v) {
                $scope.editingValidation = { originalField: v.field, field: v.field, pattern: v.pattern, errorMessage: v.errorMessage };
            };
            $scope.cancelEditValidation = function () { $scope.editingValidation = null; };
            $scope.saveValidation = function () {
                var v = $scope.editingValidation;
                if (!v || !v.field || !v.pattern) return;
                $scope.config.fieldValidation = $scope.config.fieldValidation || {};
                if (v.originalField && v.originalField !== v.field) {
                    delete $scope.config.fieldValidation[v.originalField];
                }
                $scope.config.fieldValidation[v.field.trim()] = {
                    pattern: v.pattern,
                    errorMessage: v.errorMessage || ''
                };
                $scope.editingValidation = null;
                rebuildViews();
                $scope.saveAll('Saved field validation rule for "' + v.field + '".');
            };
            $scope.deleteValidation = function (field) {
                if (!window.confirm('Delete validation rule for "' + field + '"?')) return;
                delete $scope.config.fieldValidation[field];
                rebuildViews();
                $scope.saveAll('Deleted validation rule for "' + field + '".');
            };

            $scope.loadOverview();
        }]);
