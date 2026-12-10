with open('apps/ui/app/clinical/consultation/controllers/orderController.js', 'r', encoding='utf-8') as f:
    content = f.read()

old_block = """            var initTestConceptToParentsMapping = function () {
                var allLeftCategories = $scope.getOrderTemplate($scope.activeTab.name).setMembers;
                _.each(allLeftCategories, function (leftCategory) {
                    _.each(leftCategory.setMembers, function (member) {
                        if (member.setMembers.length !== 0) {
                            _.each(member.setMembers, function (child) {
                                if (testConceptToParentsMapping[child.uuid] === undefined) {
                                    testConceptToParentsMapping[child.uuid] = [];
                                }
                                testConceptToParentsMapping[child.uuid].push(member.uuid);
                            });
                        }
                    });
                });
            };

            var init = function () {
                $scope.tabs = [];
                _.forEach($scope.allOrdersTemplates, function (item) {
                    var conceptName = $scope.getName(item);
                    var tabName = conceptName || item.name.name;
                    var key = '\\'' + tabName + '\\'';
                    $scope.allOrdersTemplates[key] = $scope.filterOrderTemplateByClassMap(item);
                    $scope.tabs.push({name: tabName, topLevelConcept: item.name.name});
                });
                if ($scope.tabs) {
                    $scope.activateTab($scope.tabs[0]);
                    initTestConceptToParentsMapping();
                }
            };

            $scope.isRetrospectiveMode = function () {
                return !_.isEmpty(retrospectiveEntryService.getRetrospectiveEntry());
            };

            $scope.activateTab = function (tab) {
                fetchInactiveTests();
                if (tab.klass === "active") {
                    tab.klass = "";
                    $scope.activeTab = undefined;
                } else {
                    collapseExistingActiveSection($scope.activeTab);
                    $scope.activeTab = tab;
                    $scope.activeTab.klass = "active";
                    $scope.activeFilterCategory = null;
                    $scope.updateSelectedOrdersForActiveTab();
                    initTestConceptToParentsMapping();
                    showFirstLeftCategoryByDefault();
                    buildAllCategories();
                }
            };"""

new_block = """            var buildAllCategories = function () {
                var classes = {};
                var template = $scope.activeTab ? $scope.getOrderTemplate($scope.activeTab.name) : null;
                if (template && template.setMembers) {
                    _.forEach(template.setMembers, function (cat) {
                        _.forEach(cat.setMembers || [], function (test) {
                            if (test.conceptClass && test.conceptClass.name) {
                                classes[test.conceptClass.name] = test.conceptClass.description || test.conceptClass.name;
                            }
                        });
                    });
                }
                $scope.allCategories = _.sortBy(_.map(Object.keys(classes), function (name) {
                    return {name: name, description: classes[name]};
                }), 'name');
            };

            var initTestConceptToParentsMapping = function () {
                var template = $scope.activeTab ? $scope.getOrderTemplate($scope.activeTab.name) : null;
                var allLeftCategories = template ? (template.setMembers || []) : [];
                _.each(allLeftCategories, function (leftCategory) {
                    _.each(leftCategory.setMembers || [], function (member) {
                        if (member.setMembers && member.setMembers.length !== 0) {
                            _.each(member.setMembers, function (child) {
                                if (testConceptToParentsMapping[child.uuid] === undefined) {
                                    testConceptToParentsMapping[child.uuid] = [];
                                }
                                testConceptToParentsMapping[child.uuid].push(member.uuid);
                            });
                        }
                    });
                });
            };

            var init = function () {
                $scope.tabs = [];
                var seenTabNames = {};
                _.forEach($scope.allOrdersTemplates, function (item) {
                    if (!item) return;
                    var conceptName = $scope.getName(item);
                    var fullName = item.name ? (item.name.name || item.name.display) : '';
                    var tabName = conceptName || fullName || 'Orders';
                    if (seenTabNames[tabName]) return;
                    seenTabNames[tabName] = true;

                    var key = '\\'' + tabName + '\\'';
                    var filtered = $scope.filterOrderTemplateByClassMap(item);
                    $scope.allOrdersTemplates[key] = filtered;
                    $scope.allOrdersTemplates[tabName] = filtered;
                    if (fullName) {
                        $scope.allOrdersTemplates['\\'' + fullName + '\\''] = filtered;
                        $scope.allOrdersTemplates[fullName] = filtered;
                    }
                    $scope.tabs.push({name: tabName, topLevelConcept: fullName || tabName});
                });
                if ($scope.tabs && $scope.tabs.length > 0) {
                    $scope.activateTab($scope.tabs[0]);
                }
            };

            $scope.isRetrospectiveMode = function () {
                return !_.isEmpty(retrospectiveEntryService.getRetrospectiveEntry());
            };

            $scope.activateTab = function (tab) {
                if (!tab) return;
                fetchInactiveTests();
                if ($scope.activeTab === tab && tab.klass === "active") {
                    tab.klass = "";
                    $scope.activeTab = undefined;
                } else {
                    collapseExistingActiveSection($scope.activeTab);
                    $scope.activeTab = tab;
                    $scope.activeTab.klass = "active";
                    tab.klass = "active";
                    $scope.activeFilterCategory = null;
                    $scope.activeTypeFilter = 'all';
                    $scope.updateSelectedOrdersForActiveTab();
                    initTestConceptToParentsMapping();
                    showFirstLeftCategoryByDefault();
                    buildAllCategories();
                }
            };"""

assert old_block in content, 'old_block not found!'
content = content.replace(old_block, new_block, 1)

old_block_2 = """            $scope.getOrderTemplate = function (templateName) {
                var key = '\\'' + templateName + '\\'';
                return $scope.allOrdersTemplates[key];
            };

            $scope.filterOrderTemplateByClassMap = function (orderTemplate) {
                var orderTypeClassMapConfig = appService.getAppDescriptor().getConfig("orderTypeClassMap");
                var orderTypeClassMap = orderTypeClassMapConfig ? orderTypeClassMapConfig.value : {};
                var orderTypeName = $scope.getNameInDefaultLocale(orderTemplate);

                if (orderTypeClassMap[orderTypeName]) {
                    var orderClasses = orderTypeClassMap[orderTypeName];
                    var filteredOrderTemplate = angular.copy(orderTemplate);

                    filteredOrderTemplate.setMembers = filteredOrderTemplate.setMembers
                        .map(function (category) {
                            category.setMembers = category.setMembers.filter(function (test) {
                                return orderClasses.includes(test.conceptClass.name);
                            });
                            return category;
                        });

                    return filteredOrderTemplate;
                }

                return orderTemplate;
            };

            $scope.showLeftCategoryTests = function (leftCategory) {
                collapseExistingActiveSection($scope.activeTab.leftCategory);
                $scope.activeTab.leftCategory = leftCategory;
                $scope.activeTab.leftCategory.klass = "active";
                $scope.activeTab.leftCategory.groups = $scope.getConceptClassesInSet(leftCategory);
            };"""

new_block_2 = """            $scope.getOrderTemplate = function (templateName) {
                if (!templateName) return null;
                var key = '\\'' + templateName + '\\'';
                return $scope.allOrdersTemplates[key] || $scope.allOrdersTemplates[templateName];
            };

            $scope.filterOrderTemplateByClassMap = function (orderTemplate) {
                if (!orderTemplate) return orderTemplate;
                var orderTypeClassMapConfig = appService.getAppDescriptor().getConfig("orderTypeClassMap");
                var orderTypeClassMap = orderTypeClassMapConfig ? orderTypeClassMapConfig.value : {};
                var orderTypeName = $scope.getNameInDefaultLocale(orderTemplate);
                var shortName = $scope.getName(orderTemplate);

                var orderClasses = orderTypeClassMap[orderTypeName] || orderTypeClassMap[shortName];
                if (orderClasses && orderClasses.length > 0) {
                    var filteredOrderTemplate = angular.copy(orderTemplate);

                    filteredOrderTemplate.setMembers = (filteredOrderTemplate.setMembers || [])
                        .map(function (category) {
                            if (category.setMembers) {
                                category.setMembers = category.setMembers.filter(function (test) {
                                    return test.conceptClass && orderClasses.includes(test.conceptClass.name);
                                });
                            }
                            return category;
                        });

                    return filteredOrderTemplate;
                }

                return orderTemplate;
            };

            $scope.showLeftCategoryTests = function (leftCategory) {
                if (!leftCategory) return;
                if ($scope.activeTab && $scope.activeTab.leftCategory) {
                    collapseExistingActiveSection($scope.activeTab.leftCategory);
                }
                leftCategory.klass = "active";
                leftCategory.groups = $scope.getConceptClassesInSet(leftCategory);
                if ($scope.activeTab) {
                    $scope.activeTab.leftCategory = leftCategory;
                }
                var activeTabObj = _.find($scope.tabs, function (t) {
                    return $scope.activeTab && t.name === $scope.activeTab.name;
                });
                if (activeTabObj) {
                    activeTabObj.leftCategory = leftCategory;
                }
            };"""

assert old_block_2 in content, 'old_block_2 not found!'
content = content.replace(old_block_2, new_block_2, 1)

old_sf = """            var showFirstLeftCategoryByDefault = function () {
                if (!$scope.activeTab.leftCategory) {
                    var allLeftCategories = $scope.getOrderTemplate($scope.activeTab.name).setMembers;
                    if (allLeftCategories.length > 0) {
                        $scope.showLeftCategoryTests(allLeftCategories[0]);
                    }
                }
            };"""

new_sf = """            var showFirstLeftCategoryByDefault = function () {
                if (!$scope.activeTab.leftCategory) {
                    var template = $scope.getOrderTemplate($scope.activeTab.name);
                    var allLeftCategories = template ? (template.setMembers || []) : [];
                    if (allLeftCategories.length > 0) {
                        $scope.showLeftCategoryTests(allLeftCategories[0]);
                    }
                } else {
                    $scope.showLeftCategoryTests($scope.activeTab.leftCategory);
                }
            };"""

assert old_sf in content, 'old_sf not found!'
content = content.replace(old_sf, new_sf, 1)

old_filter = """            $scope.activeTypeFilter = 'panels';
            $scope.allCategories = [];

            $scope.resetSearchString = function () {
                $scope.search.string = '';
            };

            $scope.filterByConceptClass = function (test) {
                if (!$scope.activeTab || !$scope.activeTab.leftCategory || !$scope.activeTab.leftCategory.groups) return false;
                var groupNames = $scope.activeTab.leftCategory.groups.map(function (g) { return g.name; });
                if (groupNames.indexOf(test.conceptClass.name) === -1) return false;
                if ($scope.activeFilterCategory && test.conceptClass.name !== $scope.activeFilterCategory) return false;
                if ($scope.matchesTypeFilter && !$scope.matchesTypeFilter(test)) return false;
                return true;
            };

            $scope.filterByGroupAndClass = function (group) {
                return function (test) {
                    if (!test || !test.conceptClass) return false;
                    if (group && test.conceptClass.name !== group.name) return false;
                    if ($scope.activeFilterCategory && test.conceptClass.name !== $scope.activeFilterCategory) return false;
                    if ($scope.matchesTypeFilter && !$scope.matchesTypeFilter(test)) return false;
                    return true;
                };
            };

            $scope.filterBySearchString = function (test) {
                if (!$scope.search.string) return true;
                var searchLower = _.toLower($scope.search.string);
                return _.some(test.names, function (n) {
                    return _.includes(_.toLower(n.name), searchLower);
                });
            };

            $scope.setFilterCategory = function (categoryName) {
                $scope.activeFilterCategory = categoryName;
            };

            $scope.setTypeFilter = function (type) {
                $scope.activeTypeFilter = ($scope.activeTypeFilter === type) ? type : type;
            };

            var isPanel = function (test) {
                return test.conceptClass.name === 'LabSet' || test.conceptClass.name === 'Set';
            };

            var isLabTest = function (test) {
                return test.conceptClass.name === 'Test' || test.conceptClass.name === 'LabTest';
            };

            $scope.matchesTypeFilter = function (test) {
                if (!$scope.activeTypeFilter) return true;
                if ($scope.activeTypeFilter === 'panels') return isPanel(test);
                if ($scope.activeTypeFilter === 'labtest') return isLabTest(test);
                if ($scope.activeTypeFilter === 'other') return !isPanel(test) && !isLabTest(test);
                return true;
            };

            $scope.getTypeCount = function (type) {
                var template = $scope.getOrderTemplate($scope.activeTab.name);
                if (!template || !template.setMembers) return 0;
                var count = 0;
                _.forEach(template.setMembers, function (cat) {
                    _.forEach(cat.setMembers || [], function (test) {
                        if (type === 'panels' && isPanel(test)) count++;
                        else if (type === 'labtest' && isLabTest(test)) count++;
                        else if (type === 'other' && !isPanel(test) && !isLabTest(test)) count++;
                    });
                });
                return count;
            };"""

new_filter = """            $scope.activeTypeFilter = 'all';
            $scope.allCategories = [];

            $scope.resetSearchString = function () {
                $scope.search.string = '';
            };

            $scope.filterByConceptClass = function (test) {
                if (!$scope.activeTab || !$scope.activeTab.leftCategory || !$scope.activeTab.leftCategory.groups) return false;
                var groupNames = $scope.activeTab.leftCategory.groups.map(function (g) { return g.name; });
                if (groupNames.indexOf(test.conceptClass.name) === -1) return false;
                if ($scope.activeFilterCategory && test.conceptClass.name !== $scope.activeFilterCategory) return false;
                if ($scope.matchesTypeFilter && !$scope.matchesTypeFilter(test)) return false;
                return true;
            };

            $scope.filterByGroupAndClass = function (group) {
                return function (test) {
                    if (!test || !test.conceptClass) return false;
                    if (group && test.conceptClass.name !== group.name) return false;
                    if ($scope.activeFilterCategory && test.conceptClass.name !== $scope.activeFilterCategory) return false;
                    if ($scope.matchesTypeFilter && !$scope.matchesTypeFilter(test)) return false;
                    return true;
                };
            };

            $scope.filterBySearchString = function (test) {
                if (!$scope.search.string) return true;
                var searchLower = _.toLower($scope.search.string);
                return _.some(test.names, function (n) {
                    return _.includes(_.toLower(n.name), searchLower);
                });
            };

            $scope.setFilterCategory = function (categoryName) {
                $scope.activeFilterCategory = categoryName;
            };

            $scope.setTypeFilter = function (type) {
                $scope.activeTypeFilter = type;
            };

            var isPanel = function (test) {
                return test.conceptClass && (test.conceptClass.name === 'LabSet' || test.conceptClass.name === 'Set' || test.conceptClass.name === 'ConvSet');
            };

            var isLabTest = function (test) {
                return test.conceptClass && (test.conceptClass.name === 'Test' || test.conceptClass.name === 'LabTest');
            };

            $scope.matchesTypeFilter = function (test) {
                if (!$scope.activeTypeFilter || $scope.activeTypeFilter === 'all') return true;
                if ($scope.activeTypeFilter === 'panels') return isPanel(test);
                if ($scope.activeTypeFilter === 'labtest') return isLabTest(test);
                if ($scope.activeTypeFilter === 'other') return !isPanel(test) && !isLabTest(test);
                return true;
            };

            $scope.getTypeCount = function (type) {
                var template = $scope.activeTab ? $scope.getOrderTemplate($scope.activeTab.name) : null;
                if (!template || !template.setMembers) return 0;
                var count = 0;
                _.forEach(template.setMembers, function (cat) {
                    _.forEach(cat.setMembers || [], function (test) {
                        if (type === 'all') count++;
                        else if (type === 'panels' && isPanel(test)) count++;
                        else if (type === 'labtest' && isLabTest(test)) count++;
                        else if (type === 'other' && !isPanel(test) && !isLabTest(test)) count++;
                    });
                });
                return count;
            };"""

assert old_filter in content, 'old_filter not found!'
content = content.replace(old_filter, new_filter, 1)

dup_bac = """            var buildAllCategories = function () {
                var classes = {};
                var template = $scope.getOrderTemplate($scope.activeTab.name);
                if (template && template.setMembers) {
                    _.forEach(template.setMembers, function (cat) {
                        _.forEach(cat.setMembers || [], function (test) {
                            if (test.conceptClass && test.conceptClass.name) {
                                classes[test.conceptClass.name] = test.conceptClass.description || test.conceptClass.name;
                            }
                        });
                    });
                }
                $scope.allCategories = _.sortBy(_.map(Object.keys(classes), function (name) {
                    return {name: name, description: classes[name]};
                }), 'name');
            };"""

if dup_bac in content:
    content = content.replace(dup_bac, '// buildAllCategories hoisted above', 1)

with open('apps/ui/app/clinical/consultation/controllers/orderController.js', 'w', encoding='utf-8') as f:
    f.write(content)

print('Updated orderController.js successfully!')
