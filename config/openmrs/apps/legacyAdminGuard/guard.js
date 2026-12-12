/*
 * BMH guard for the legacy OpenMRS web UI (/openmrs/...). Added to every legacy page by the proxy
 * (bahmni-proxy.conf, mod_substitute). Policy (2026-12-12):
 *   - Only users with the "System Developer" or "SuperAdmin" role may use the legacy OpenMRS pages.
 *   - "SuperAdmin" (without System Developer) sees only the "Users" and "Bed Management" sections of
 *     Administration and the "Dictionary" (concept dictionary) menu; "Manage Privileges" is System Developer
 *     only. Other legacy pages send them back.
 *   - Users without System Developer never see the "System Developer" role option.
 * This file hides and redirects in the browser. The hard limits are OpenMRS privileges
 * (View Administration Functions, Manage Privileges, Assign System Developer Role), set by
 * migrations/2026-12-12-legacy-openmrs-access.sql.
 */
(function () {
    'use strict';
    var SD = 'System Developer', SA = 'SuperAdmin';
    var path = window.location.pathname;
    // Pages a SuperAdmin may open (besides System Developer, who may open everything)
    var SA_ALLOWED = [
        /^\/openmrs\/?$/, /^\/openmrs\/index\.htm/, /^\/openmrs\/login/, /^\/openmrs\/logout/, /^\/openmrs\/options\.form/,
        /^\/openmrs\/admin\/?(index\.htm)?$/,
        /^\/openmrs\/admin\/users\/(?!privilege)/,
        /^\/openmrs\/dictionary\//,
        /bedmanagement/i
    ];
    var PUBLIC = [/^\/openmrs\/login/, /^\/openmrs\/logout/, /^\/openmrs\/initialsetup/, /^\/openmrs\/forgotPassword/];

    function isPublic() { return PUBLIC.some(function (r) { return r.test(path); }); }
    if (isPublic()) { return; }

    // Hide the page until the role check is done (never longer than 4 s, so a failure never blanks it)
    var style = document.createElement('style');
    style.id = 'bmh-guard-hide';
    style.textContent = 'body{visibility:hidden !important}';
    (document.head || document.documentElement).appendChild(style);
    function reveal() { var s = document.getElementById('bmh-guard-hide'); if (s) { s.parentNode.removeChild(s); } }
    var failSafe = setTimeout(reveal, 4000);

    function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
    function hide(el) { if (el) { el.style.display = 'none'; } }
    function closestRow(el) {
        while (el && el !== document.body) {
            if (/^(LI|TR|LABEL|P)$/.test(el.tagName)) { return el; }
            el = el.parentNode;
        }
        return null;
    }

    function hideSystemDeveloperOption() {
        // checkboxes / options whose value or label is "System Developer" (user form, role form, lists)
        each('input[type=checkbox], input[type=radio]', function (cb) {
            var lbl = cb.id && document.querySelector('label[for="' + cb.id + '"]');
            var text = (cb.value || '') + ' ' + (lbl ? lbl.textContent : '') + ' ' + (cb.nextSibling && cb.nextSibling.textContent || '');
            if (text.indexOf(SD) >= 0 && cb.value !== SA && !cb.checked) {
                hide(cb); hide(lbl);
                if (cb.nextSibling && cb.nextSibling.nodeType === 3) { cb.nextSibling.textContent = ''; }
                var row = closestRow(cb);
                if (row && row.textContent.trim().indexOf(SD) === 0) { hide(row); }
            }
        });
        each('option', function (o) { if ((o.value || o.textContent).trim() === SD) { o.parentNode.removeChild(o); } });
    }

    function limitSuperAdmin() {
        var allowed = SA_ALLOWED.some(function (r) { return r.test(path); });
        if (!allowed) {
            window.location.replace('/openmrs/admin/index.htm?bmhDenied=' + encodeURIComponent(path));
            return false;
        }
        // Top menu: keep Home, Dictionary and Administration only
        each('#banner a, #navList a, .navList a, .nav a, #gutter a', function (a) {
            var t = (a.textContent || '').trim();
            if (/Find\/Create Patient|Cohort Builder|Reporting/i.test(t)) { hide(closestRow(a) || a); }
        });
        // Administration index: keep the Users and Bed Management sections
        if (/^\/openmrs\/admin\/?(index\.htm)?$/.test(path)) {
            each('.adminMenuList', function (box) {
                var h = box.querySelector('h4');
                var title = h ? h.textContent.trim() : '';
                if (!/^Users$/i.test(title) && !/bed\s*management/i.test(title)) { hide(box); }
            });
            each('a[href*="privilege.list"]', function (a) { hide(closestRow(a) || a); });
            var denied = /bmhDenied=([^&]+)/.exec(window.location.search);
            if (denied) {
                var msg = document.createElement('div');
                msg.style.cssText = 'margin:10px 0;padding:10px 14px;border:1px solid #f5c6cb;background:#f8d7da;color:#721c24;border-radius:6px;font-weight:bold';
                msg.textContent = 'That page (' + decodeURIComponent(denied[1]) + ') is for System Developers only. SuperAdmin can use Users, Bed Management and the Dictionary.';
                var c = document.getElementById('content') || document.body;
                c.insertBefore(msg, c.firstChild);
            }
        }
        return true;
    }

    function run(user) {
        var roles = (user.roles || []).map(function (r) { return r.name || r.display || r; });
        var isSD = roles.indexOf(SD) >= 0;
        var isSA = roles.indexOf(SA) >= 0;
        if (isSD) { reveal(); return; }
        if (!isSA) {
            window.location.replace('/bahmni/home/index.html#/dashboard?bmhLegacyDenied=1');
            return;
        }
        if (limitSuperAdmin() !== false) {
            hideSystemDeveloperOption();
            reveal();
        }
    }

    function check() {
        var xhr = new XMLHttpRequest();
        xhr.open('GET', '/openmrs/ws/rest/v1/session?v=custom:(authenticated,user:(username,roles:(name)))', true);
        xhr.setRequestHeader('Accept', 'application/json');
        xhr.onload = function () {
            clearTimeout(failSafe);
            try {
                var d = JSON.parse(xhr.responseText || '{}');
                if (!d.authenticated || !d.user) { reveal(); return; }   // login page etc.
                run(d.user);
            } catch (e) { reveal(); }
        };
        xhr.onerror = function () { clearTimeout(failSafe); reveal(); };
        xhr.send();
    }

    if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', check); } else { check(); }
})();
