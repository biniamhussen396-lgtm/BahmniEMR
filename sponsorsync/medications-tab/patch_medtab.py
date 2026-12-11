"""Medications tab: hide non-Dagu drugs from the search, flag Dagu stock, fix layout.
Usage: python patch_medtab.py <ui app dir (folder holding clinical/, common/, styles/)>
Patches in place; stops without writing anything if a pattern is not found exactly once."""
import os
import sys

root = sys.argv[1]
V = '20261211'


def patch(rel, pairs):
    p = os.path.join(root, rel)
    raw = open(p, 'rb').read().decode('utf-8')
    crlf = '\r\n' in raw
    s = raw.replace('\r\n', '\n')
    for old, new in pairs:
        n = s.count(old)
        if n != 1:
            raise SystemExit('%s: expected 1 match, found %d: %r' % (rel, n, old[:80]))
        s = s.replace(old, new)
    if crlf:
        s = s.replace('\n', '\r\n')
    return p, s


out = []

# ---------------- drugCatalogService.js ----------------
STOCK_SVC = r'''
        // Dagu stock (eAPTs /drug-stock): reloaded when older than 5 minutes.
        var stockCache = null;
        var stockPromise = null;
        var STOCK_TTL = 5 * 60 * 1000;
        var loadDaguStock = function (forceReload) {
            if (stockCache && stockCache.loaded && !forceReload && (Date.now() - stockCache.at) < STOCK_TTL) {
                return $q.when(stockCache);
            }
            if (stockPromise && !forceReload) {
                return stockPromise;
            }
            stockPromise = $http.get('/eapts/drug-stock' + (forceReload ? '?refresh=1' : ''), { timeout: 15000 })
                .then(function (res) {
                    var d = res.data || {};
                    stockCache = d.success
                        ? { loaded: true, at: Date.now(), items: d.items || {}, holders: d.holders || [], updatedAt: d.updatedAt }
                        : { loaded: false, at: Date.now(), items: {} };
                    stockPromise = null;
                    return stockCache;
                })
                .catch(function () {
                    stockPromise = null;
                    stockCache = { loaded: false, at: Date.now(), items: {} };
                    return stockCache;
                });
            return stockPromise;
        };

        // { status: 'in' | 'out' | 'none', quantity, unit } or null when unknown.
        // 'none' = in the Dagu list but never stocked.
        var getDrugStock = function (drugUuid) {
            if (!stockCache || !stockCache.loaded || !drugUuid) {
                return null;
            }
            var s = stockCache.items[String(drugUuid).toLowerCase()];
            if (s) {
                return { status: s.q > 0 ? 'in' : 'out', quantity: s.q, unit: s.u || '' };
            }
            if (daguCache && daguCache.loaded && daguCache.uuidMap[drugUuid]) {
                return { status: 'none', quantity: 0, unit: '' };
            }
            return null;
        };

        return {'''

out.append(patch('common/services/drugCatalogService.js', [
    ('\n        return {', STOCK_SVC),
    ('            isDrugInDagu: isDrugInDagu,',
     '            isDrugInDagu: isDrugInDagu,\n            loadDaguStock: loadDaguStock,\n            getDrugStock: getDrugStock,'),
]))

# ---------------- addTreatmentController.js ----------------
OLD_RESULTS = '''                var results = _.flatten(listOfDrugSynonyms);
                _.forEach(results, function (item) {'''
NEW_RESULTS = '''                var results = _.flatten(listOfDrugSynonyms);
                // Offer only drugs and supplies that are in Dagu (eAPTs). When the Dagu list
                // could not be loaded isDrugInDagu() is null and nothing is hidden.
                results = _.filter(results, function (item) {
                    return !(item && item.drug && drugCatalogService.isDrugInDagu(item.drug.uuid, item.drug.name) === false);
                });
                _.forEach(results, function (item) {'''

OLD_NOTIN = '''                        if (drugCatalogService.isDrugInDagu(item.drug.uuid, item.drug.name) === false) {
                            if (item.label && item.label.indexOf('[Not in Dagu]') === -1) {
                                item.label = '⚠️ [Not in Dagu] ' + item.label;
                            }
                        }'''
NEW_NOTIN = '''                        if (item.label) {
                            item.label = item.label.replace(/\\s*\\(N\\/A\\)\\s*$/, '');
                        }
                        var stock = drugCatalogService.getDrugStock(item.drug.uuid);
                        if (stock) {
                            item.cssClass = 'dagu-stock-' + stock.status;
                            item.title = stock.status === 'in'
                                ? 'In stock in Dagu: ' + stock.quantity + (stock.unit ? ' ' + stock.unit : '')
                                : (stock.status === 'out' ? 'Stock out in Dagu' : 'In the Dagu list, not stocked yet');
                        }'''

out.append(patch('clinical/consultation/controllers/addTreatmentController.js', [
    ('            drugCatalogService.loadDaguCatalog();\n',
     '''            drugCatalogService.loadDaguCatalog();
            drugCatalogService.loadDaguStock();

            $scope.selectedDrugStock = function () {
                if (!$scope.treatment || !$scope.treatment.drug || !$scope.treatment.drug.uuid) {
                    return null;
                }
                return drugCatalogService.getDrugStock($scope.treatment.drug.uuid);
            };
'''),
    (OLD_RESULTS, NEW_RESULTS),
    (OLD_NOTIN, NEW_NOTIN),
]))

# ---------------- bahmniAutocomplete.js ----------------
OLD_OPEN = '''                $timeout(function() {
                    angular.element('.ui-menu-item a').each(function() {
                        if (angular.element(this).text().includes('out-of-stock')) {
                            angular.element(this).closest('.ui-menu-item').addClass('out-of-stock');
                        }
                    });
                }, 0);'''
NEW_OPEN = '''                $timeout(function() {
                    var menu = element.autocomplete('widget');
                    menu.toggleClass('drug-search-menu', attrs.id === 'drug-name');
                    menu.find('li.ui-menu-item').each(function() {
                        var li = angular.element(this);
                        var item = li.data('ui-autocomplete-item') || li.data('item.autocomplete');
                        if (item && item.cssClass) {
                            li.addClass(item.cssClass);
                        }
                        if (item && item.title) {
                            li.attr('title', item.title);
                        }
                        if (li.find('a').text().indexOf('out-of-stock') !== -1) {
                            li.addClass('out-of-stock');
                        }
                    });
                }, 0);'''
out.append(patch('common/ui-helper/directives/bahmniAutocomplete.js', [(OLD_OPEN, NEW_OPEN)]))

# ---------------- addTreatment.html ----------------
OLD_STYLE = '''<style>
    .out-of-stock a {
        color: red !important; /* Change text color to red for out-of-stock items */
    }
</style
<div class="treatment-data-container clearfix">'''
NEW_STYLE = '''<div class="treatment-data-container clearfix">'''

i1 = '''                        <div ng-if="isSelectedDrugNotInDagu()" style="margin-top: 6px;">'''
OLD_BADGES_START = i1
NEW_BADGES = '''                        <div class="dagu-drug-status" ng-if="treatment.drug.uuid">
                            <span class="dagu-badge dagu-badge-in" ng-if="selectedDrugStock().status === 'in'" title="Usable stock in Dagu">
                                <i class="fa fa-check-circle"></i> In stock in Dagu &middot; {{selectedDrugStock().quantity | number}} {{selectedDrugStock().unit}}
                            </span>
                            <span class="dagu-badge dagu-badge-out" ng-if="selectedDrugStock().status === 'out'">
                                <i class="fa fa-ban"></i> Stock out in Dagu &ndash; the pharmacy may not be able to dispense it
                            </span>
                            <span class="dagu-badge dagu-badge-none" ng-if="selectedDrugStock().status === 'none'">
                                <i class="fa fa-info-circle"></i> In the Dagu list, not stocked yet
                            </span>
                            <span class="dagu-badge dagu-badge-in" ng-if="!selectedDrugStock() && isSelectedDrugInDagu()">
                                <i class="fa fa-check-circle"></i> Available in Dagu (eAPTs)
                            </span>
                            <span class="dagu-badge dagu-badge-warn" ng-if="isSelectedDrugNotInDagu()">
                                <i class="fa fa-exclamation-triangle"></i> Not in the Dagu (eAPTs) list
                            </span>
                        </div>
'''


def replace_badges(s):
    a = s.index(OLD_BADGES_START)
    marker = 'Available in Dagu (eAPTs)'
    b = s.index(marker, a)
    end = s.index('</div>\n', b) + len('</div>\n')
    return s[:a] + NEW_BADGES + s[end:]


p, s = patch('clinical/consultation/views/treatmentSections/addTreatment.html', [(OLD_STYLE, NEW_STYLE)])
crlf = '\r\n' in s
s = s.replace('\r\n', '\n')
if s.count(OLD_BADGES_START) != 1 or s.count('Available in Dagu (eAPTs)') != 1:
    raise SystemExit('addTreatment.html: badge block not found exactly once')
s = replace_badges(s)
if crlf:
    s = s.replace('\n', '\r\n')
out.append((p, s))

# ---------------- clinical/index.html ----------------
out.append(patch('clinical/index.html', [
    ('    <link rel="stylesheet" href="../styles/clinical.css" />',
     '    <link rel="stylesheet" href="../styles/clinical.css" />\n    <link rel="stylesheet" href="../styles/eapts-medications.css?v=%s" />' % V),
    ('<script src="../common/ui-helper/directives/bahmniAutocomplete.js"></script>',
     '<script src="../common/ui-helper/directives/bahmniAutocomplete.js?v=%s"></script>' % V),
    ('<script src="../common/services/drugCatalogService.js?v=1.0"></script>',
     '<script src="../common/services/drugCatalogService.js?v=%s"></script>' % V),
    ('<script src="consultation/controllers/addTreatmentController.js"></script>',
     '<script src="consultation/controllers/addTreatmentController.js?v=%s"></script>' % V),
]))

for p, s in out:
    open(p, 'wb').write(s.encode('utf-8'))
    print('patched', os.path.relpath(p, root))
