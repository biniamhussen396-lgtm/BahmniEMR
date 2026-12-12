'use strict';

// Dagu Mappings: every OpenMRS -> Dagu mapping eAPTs uses, one tab per kind.
angular.module('bahmni.emr.eapts')
    .controller('EaptsDaguMappingsController', ['$scope', '$http', '$timeout', '$location', function ($scope, $http, $timeout, $location) {
        var BASE = '/eapts/dagu-mappings';
        $scope.types = [];
        $scope.active = null;
        $scope.data = null;
        $scope.loading = false;
        $scope.filter = { text: '', kind: '' };
        $scope.limit = 300;
        $scope.showMore = function () { $scope.limit += 500; };
        $scope.setKind = function (k) { $scope.filter.kind = k; $scope.limit = 300; };
        $scope.banner = null;
        $scope.form = null;

        function err(e) { return (e && e.data && e.data.error) || (e && e.statusText) || 'Request failed'; }
        function flash(ok, msg) {
            $scope.banner = { ok: ok, msg: msg };
            if (ok) $timeout(function () { if ($scope.banner && $scope.banner.msg === msg) $scope.banner = null; }, 6000);
        }

        $scope.loadTypes = function () {
            return $http.get(BASE + '/types').then(function (r) {
                $scope.types = r.data.types || [];
                if (!$scope.active) {
                    var want = $location.search().tab;
                    var t = $scope.types.filter(function (x) { return x.key === want; })[0] || $scope.types[0];
                    if (t) $scope.select(t);
                }
            }, function (e) { flash(false, 'Could not load the mapping list: ' + err(e)); });
        };

        $scope.select = function (t) {
            $scope.active = t;
            $scope.form = null;
            $scope.filter.text = '';
            $scope.filter.kind = '';
            $scope.limit = 300;
            $scope.reload();
        };

        $scope.reload = function () {
            if (!$scope.active) return;
            var key = $scope.active.key;
            $scope.loading = true;
            $scope.data = null;
            $http.get(BASE + '/' + key).then(function (r) {
                if ($scope.active.key !== key) return;
                $scope.data = r.data;
                $scope.loading = false;
            }, function (e) {
                $scope.loading = false;
                flash(false, 'Could not load ' + $scope.active.label + ': ' + err(e));
            });
        };

        function isProblem(r) {
            return r.direct ? (r.omrsStatus === 'retired' || r.omrsStatus === 'missing') : ((!r.daguName && !r.unverified) || r.daguMissing);
        }
        $scope.rows = function () {
            if (!$scope.data) return [];
            var q = ($scope.filter.text || '').toLowerCase().trim();
            var kind = $scope.filter.kind;
            if (!q && !kind) return $scope.data.rows;
            return $scope.data.rows.filter(function (r) {
                if (kind === 'mapped' && r.direct) return false;
                if (kind === 'direct' && !r.direct) return false;
                if (kind === 'problem' && !isProblem(r)) return false;
                return !q || [r.emrName, r.key, r.daguName, r.daguRowguid, r.daguId, r.omrsStatus].join(' ').toLowerCase().indexOf(q) !== -1;
            });
        };
        $scope.missingCount = function () {
            return (($scope.data && $scope.data.rows) || []).filter(function (r) { return !r.direct && ((!r.daguName && !r.unverified) || r.daguMissing); }).length;
        };

        // ----- add / edit form -----
        $scope.openForm = function (row) {
            var d = $scope.data || {};
            $scope.form = {
                editing: !!row,
                isDefault: !!(row && row.isDefault),
                originalKey: row ? row.key : null,
                key: row ? row.key : '',
                emrName: row ? row.emrName : '',
                target: row ? (d.idTarget ? String(row.daguId) : (row.value || row.daguRowguid || '')) : '',
                targetName: row ? row.daguName : '',
                omrsQuery: '', omrsResults: [],
                daguQuery: '', daguResults: [],
                saving: false
            };
            if ($scope.active.key === 'diagnosisNames' && row) $scope.form.key = row.emrName;
        };
        $scope.closeForm = function () { $scope.form = null; };

        $scope.pickOpenmrs = function (o) {
            var f = $scope.form;
            f.key = $scope.data.openmrsKey === 'name' ? o.name : o.uuid;
            f.emrName = o.name;
            f.omrsResults = [];
            f.omrsQuery = o.name;
        };
        $scope.onOpenmrsSelect = function () {
            var f = $scope.form;
            var o = ($scope.data.openmrsOptions || []).filter(function (x) { return ($scope.data.openmrsKey === 'name' ? x.name : x.uuid) === f.key; })[0];
            if (o) f.emrName = o.name;
        };
        $scope.pickDagu = function (o) {
            var f = $scope.form;
            f.target = $scope.data.idTarget ? String(o.id) : o.rowguid;
            f.targetName = o.name;
            f.daguResults = [];
            f.daguQuery = o.name;
        };
        $scope.onDaguSelect = function () {
            var f = $scope.form;
            var o = ($scope.data.options || []).filter(function (x) { return ($scope.data.idTarget ? String(x.id) : x.rowguid) === f.target; })[0];
            f.targetName = o ? o.name : '';
        };

        var timers = {};
        $scope.search = function (side) {
            var f = $scope.form;
            var q = side === 'dagu' ? f.daguQuery : f.omrsQuery;
            if (timers[side]) $timeout.cancel(timers[side]);
            if (!q || q.length < 2) { f[side === 'dagu' ? 'daguResults' : 'omrsResults'] = []; return; }
            timers[side] = $timeout(function () {
                f[side + 'Searching'] = true;
                $http.get(BASE + '/' + $scope.active.key + '/search', { params: { side: side, q: q } }).then(function (r) {
                    f[side === 'dagu' ? 'daguResults' : 'omrsResults'] = r.data.results || [];
                    f[side + 'Searching'] = false;
                }, function (e) {
                    f[side + 'Searching'] = false;
                    flash(false, 'Search failed: ' + err(e));
                });
            }, 350);
        };

        $scope.save = function () {
            var f = $scope.form;
            var payload = { key: f.key, emrName: f.emrName || f.key, originalKey: f.originalKey };
            if ($scope.data.idTarget) payload.daguId = f.target;
            else if ($scope.active.key === 'loginRules') payload.value = f.target;
            else payload.daguRowguid = f.target;
            f.saving = true;
            $http.post(BASE + '/' + $scope.active.key, payload).then(function (r) {
                flash(true, r.data.message || 'Saved');
                $scope.form = null;
                $scope.reload();
                $scope.loadTypes();
            }, function (e) {
                f.saving = false;
                flash(false, 'Not saved: ' + err(e));
            });
        };

        $scope.remove = function (row) {
            if (!window.confirm('Remove the mapping "' + row.emrName + '" -> "' + (row.daguName || row.daguRowguid || '') + '"?')) return;
            $http.post(BASE + '/' + $scope.active.key + '/remove', { key: row.key }).then(function () {
                flash(true, 'Removed ' + row.emrName);
                $scope.reload();
                $scope.loadTypes();
            }, function (e) { flash(false, 'Not removed: ' + err(e)); });
        };

        $scope.mapUnmapped = function (o) {
            $scope.openForm(null);
            $scope.pickOpenmrs(o);
        };

        $scope.canSave = function () {
            var f = $scope.form;
            return f && !f.saving && f.key && f.target;
        };


        // ---- Access: privilege app:admin:daguMappings (or SuperAdmin / System Developer / Privilege Level: Full) ----
        $scope.access = {checked: false, ok: false, privilege: 'app:admin:daguMappings'};
        function checkAccess() {
            return $http.get('/openmrs/ws/rest/v1/session', {params: {v: 'custom:(authenticated,user:(username,privileges:(name),roles:(name)))'}})
                .then(function (r) {
                    var u = (r.data && r.data.user) || {};
                    var privs = (u.privileges || []).map(function (p) { return p.name || p; });
                    var roles = (u.roles || []).map(function (x) { return x.name || x; });
                    var superRole = ['SuperAdmin', 'System Developer', 'Privilege Level: Full'].some(function (x) { return roles.indexOf(x) >= 0; });
                    $scope.access.ok = !!(r.data && r.data.authenticated) && (superRole || privs.indexOf('app:admin:daguMappings') >= 0 || u.username === 'admin');
                }, function () { $scope.access.ok = false; })
                .finally(function () { $scope.access.checked = true; });
        }

        checkAccess().then(function () { if ($scope.access.ok) $scope.loadTypes(); });
    }]);
