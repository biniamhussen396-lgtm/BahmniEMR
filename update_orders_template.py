with open('apps/ui/app/clinical/consultation/views/orderTemplateViews/ordersTemplate.html', 'r', encoding='utf-8') as f:
    content = f.read()

old_block = """        <!-- Right: Test Grid -->
        <div class="order-test-area">
            <div class="order-test-area__empty" ng-if="!activeTab.leftCategory">
                <i class="fa fa-arrow-left"></i> Select a category from the left panel to view tests
            </div>

            <!-- Type Tabs: Panels / Lab Tests / Others -->
            <div class="order-type-tabs" ng-if="tab.leftCategory">
                <div class="order-type-tab"
                     ng-class="{'active': !activeTypeFilter || activeTypeFilter === 'panels'}"
                     ng-click="setTypeFilter('panels')">
                    <i class="fa fa-layer-group"></i> Panels
                    <span class="order-type-tab__badge">{{getTypeCount('panels')}}</span>
                </div>
                <div class="order-type-tab"
                     ng-class="{'active': activeTypeFilter === 'labtest'}"
                     ng-click="setTypeFilter('labtest')">
                    <i class="fa fa-flask"></i> Lab Tests
                    <span class="order-type-tab__badge">{{getTypeCount('labtest')}}</span>
                </div>
                <div class="order-type-tab"
                     ng-class="{'active': activeTypeFilter === 'other'}"
                     ng-click="setTypeFilter('other')">
                    <i class="fa fa-ellipsis-h"></i> Other
                    <span class="order-type-tab__badge">{{getTypeCount('other')}}</span>
                </div>
            </div>

            <!-- Scrollable test content -->
            <div class="order-test-scroll">
                <section class="order-test-group" ng-repeat="group in tab.leftCategory.groups" ng-if="tab.leftCategory">
                    <div class="order-test-group__header" ng-show="hasVisibleTestsInGroup(group.name)">
                        <h4 class="order-test-group__title">{{group.description}}</h4>
                        <span class="order-test-group__badge">{{getVisibleTestCount(group.name)}}</span>
                    </div>
                    <div class="order-test-grid" ng-show="hasVisibleTestsInGroup(group.name)">
                        <div class="order-test-card"
                             ng-repeat="test in (tab.leftCategory.setMembers | filter:filterByGroupAndClass(group) | filter:filterBySearchString)"
                             ng-click="toggleOrderSelection(test)"
                             ng-class="{
                                'active': (isActiveOrderPresent(test) || isReferralOrderPresent(test)),
                                'noteditable': isTestIndirectlyPresent(test),
                                'unavailable': isTestUnavailable(test)
                             }"
                             ng-style="isTestUnavailable(test) ? (isReferralOrderPresent(test) ? {'background-color': '#c0392b', 'color': '#ffffff', 'border-color': '#962d22', 'font-weight': 'bold'} : {'color': '#c0392b', 'border-color': '#e8c0c0', 'background-color': '#fff5f5', 'font-weight': 'bold'}) : {}"
                             ng-disabled="isTestIndirectlyPresent(test)"
                             title="{{isTestUnavailable(test) ? 'Unavailable / Reagent Stock Out' : ''}}">
                            <i class="fa fa-check-circle order-test-card__check" ng-show="isActiveOrderPresent(test) || isReferralOrderPresent(test)"></i>
                            <span class="order-test-card__name" ng-style="isTestUnavailable(test) ? (isReferralOrderPresent(test) ? {'color': '#ffffff', 'font-weight': 'bold'} : {'color': '#c0392b', 'font-weight': 'bold'}) : {}">{{getName(test)}}</span>
                            <span ng-if="isTestUnavailable(test)" class="order-stockout-tag">Stock Out</span>
                        </div>
                    </div>
                </section>
            </div>
        </div>"""

new_block = """        <!-- Right: Test Grid -->
        <div class="order-test-area">
            <div class="order-test-area__empty" ng-if="!activeTab.leftCategory && !tab.leftCategory">
                <i class="fa fa-arrow-left"></i> Select a category from the left panel to view tests
            </div>

            <!-- Type Tabs: All / Panels / Lab Tests / Others -->
            <div class="order-type-tabs" ng-if="activeTab.leftCategory || tab.leftCategory">
                <div class="order-type-tab"
                     ng-class="{'active': activeTypeFilter === 'all' || !activeTypeFilter}"
                     ng-click="setTypeFilter('all')">
                    <i class="fa fa-th-large"></i> All
                    <span class="order-type-tab__badge">{{getTypeCount('all')}}</span>
                </div>
                <div class="order-type-tab"
                     ng-class="{'active': activeTypeFilter === 'panels'}"
                     ng-click="setTypeFilter('panels')">
                    <i class="fa fa-layer-group"></i> Panels
                    <span class="order-type-tab__badge">{{getTypeCount('panels')}}</span>
                </div>
                <div class="order-type-tab"
                     ng-class="{'active': activeTypeFilter === 'labtest'}"
                     ng-click="setTypeFilter('labtest')">
                    <i class="fa fa-flask"></i> Lab Tests
                    <span class="order-type-tab__badge">{{getTypeCount('labtest')}}</span>
                </div>
                <div class="order-type-tab"
                     ng-class="{'active': activeTypeFilter === 'other'}"
                     ng-click="setTypeFilter('other')">
                    <i class="fa fa-ellipsis-h"></i> Other
                    <span class="order-type-tab__badge">{{getTypeCount('other')}}</span>
                </div>
            </div>

            <!-- Scrollable test content -->
            <div class="order-test-scroll">
                <section class="order-test-group" ng-repeat="group in (activeTab.leftCategory.groups || tab.leftCategory.groups)" ng-if="activeTab.leftCategory || tab.leftCategory">
                    <div class="order-test-group__header" ng-show="hasVisibleTestsInGroup(group.name)">
                        <h4 class="order-test-group__title">{{group.description || group.name}}</h4>
                        <span class="order-test-group__badge">{{getVisibleTestCount(group.name)}}</span>
                    </div>
                    <div class="order-test-grid" ng-show="hasVisibleTestsInGroup(group.name)">
                        <div class="order-test-card"
                             ng-repeat="test in ((activeTab.leftCategory.setMembers || tab.leftCategory.setMembers) | filter:filterByGroupAndClass(group) | filter:filterBySearchString)"
                             ng-click="toggleOrderSelection(test)"
                             ng-class="{
                                'active': (isActiveOrderPresent(test) || isReferralOrderPresent(test)),
                                'noteditable': isTestIndirectlyPresent(test),
                                'unavailable': isTestUnavailable(test)
                             }"
                             ng-style="isTestUnavailable(test) ? (isReferralOrderPresent(test) ? {'background-color': '#c0392b', 'color': '#ffffff', 'border-color': '#962d22', 'font-weight': 'bold'} : {'color': '#c0392b', 'border-color': '#e8c0c0', 'background-color': '#fff5f5', 'font-weight': 'bold'}) : {}"
                             ng-disabled="isTestIndirectlyPresent(test)"
                             title="{{isTestUnavailable(test) ? 'Unavailable / Reagent Stock Out' : ''}}">
                            <i class="fa fa-check-circle order-test-card__check" ng-show="isActiveOrderPresent(test) || isReferralOrderPresent(test)"></i>
                            <span class="order-test-card__name" ng-style="isTestUnavailable(test) ? (isReferralOrderPresent(test) ? {'color': '#ffffff', 'font-weight': 'bold'} : {'color': '#c0392b', 'font-weight': 'bold'}) : {}">{{getName(test)}}</span>
                            <span ng-if="isTestUnavailable(test)" class="order-stockout-tag">Stock Out</span>
                        </div>
                    </div>
                </section>
            </div>
        </div>"""

assert old_block in content, 'old_block not found in ordersTemplate.html!'
content = content.replace(old_block, new_block, 1)

with open('apps/ui/app/clinical/consultation/views/orderTemplateViews/ordersTemplate.html', 'w', encoding='utf-8') as f:
    f.write(content)

print('Updated ordersTemplate.html successfully!')
