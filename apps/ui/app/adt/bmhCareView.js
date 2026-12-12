/*
 * BMH 2026-12-12: Care View (InPatient app, #/home/careViewDashboard)
 *  1. The "Select a Ward" dropdown lists only the ward the user logged in to (or the ward of the room they
 *     logged in to). A login location that is not a ward (e.g. IPD, Liaison) still sees every ward.
 *  2. Dates written as "12 Dec 2026" also show the Ethiopian date: "12 Dec 2026 (EC 03/04/2019)".
 *  3. The dropdown opens on the login ward: the Care View restores the last chosen ward from
 *     localStorage "selected_wards" (and shows "Select a Ward" when that copy no longer matches a list item);
 *     without a stored choice it selects the first ward of the (filtered) list, i.e. the login ward.
 * The ward list comes from GET /openmrs/ws/rest/v1/admissionLocation (bahmni ipd micro-frontend, axios/XHR).
 */
(function () {
    'use strict';

    // ---------- login location ----------
    function loginLocation() {
        var m = document.cookie.match(/(?:^|;\s*)bahmni\.user\.location=([^;]*)/);
        if (!m) { return null; }
        try { return JSON.parse(decodeURIComponent(m[1])); } catch (e) { return null; }
    }

    function filterWards(data) {
        var login = loginLocation();
        if (!login || !login.uuid || !data || !Array.isArray(data.results)) { return data; }
        var mine = data.results.filter(function (r) {
            var w = r && r.ward;
            if (!w) { return false; }
            if (w.uuid === login.uuid) { return true; }
            return (w.childLocations || []).some(function (c) { return c && c.uuid === login.uuid; });
        });
        if (!mine.length) { return data; }       // not logged in to a ward: keep all
        var copy = {};
        Object.keys(data).forEach(function (k) { copy[k] = data[k]; });
        copy.results = mine;
        return copy;
    }

    var WARD_URL = /\/openmrs\/ws\/rest\/v1\/admissionLocation\/?(\?|$)/;

    // ---------- XHR (axios) ----------
    var XHR = window.XMLHttpRequest;
    if (XHR && !XHR.prototype.__bmhWardFilter) {
        var origOpen = XHR.prototype.open;
        var textDesc = Object.getOwnPropertyDescriptor(XHR.prototype, 'responseText');
        var respDesc = Object.getOwnPropertyDescriptor(XHR.prototype, 'response');
        XHR.prototype.open = function (method, url) {
            if (typeof url === 'string' && WARD_URL.test(url) && /^get$/i.test(method || '') && textDesc && respDesc) {
                var xhr = this, cache = null;
                var filtered = function () {
                    if (cache !== null) { return cache; }
                    var raw = textDesc.get.call(xhr);
                    try { cache = JSON.stringify(filterWards(JSON.parse(raw))); } catch (e) { cache = raw; }
                    return cache;
                };
                Object.defineProperty(xhr, 'responseText', {configurable: true, get: function () {
                    return xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300 ? filtered() : textDesc.get.call(xhr);
                }});
                Object.defineProperty(xhr, 'response', {configurable: true, get: function () {
                    var raw = respDesc.get.call(xhr);
                    if (!(xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300)) { return raw; }
                    if (raw && typeof raw === 'object') { return filterWards(raw); }
                    return typeof raw === 'string' ? filtered() : raw;
                }});
            }
            return origOpen.apply(this, arguments);
        };
        XHR.prototype.__bmhWardFilter = true;
    }

    // ---------- fetch ----------
    if (window.fetch && !window.fetch.__bmhWardFilter) {
        var origFetch = window.fetch;
        var wrapped = function (input, init) {
            var url = typeof input === 'string' ? input : (input && input.url) || '';
            var method = (init && init.method) || (input && input.method) || 'GET';
            var p = origFetch.apply(this, arguments);
            if (!WARD_URL.test(url) || !/^get$/i.test(method)) { return p; }
            return p.then(function (res) {
                if (!res.ok) { return res; }
                return res.clone().json().then(function (json) {
                    return new Response(JSON.stringify(filterWards(json)), {status: res.status, statusText: res.statusText, headers: res.headers});
                }, function () { return res; });
            });
        };
        wrapped.__bmhWardFilter = true;
        window.fetch = wrapped;
    }

    // ---------- default ward = login ward ----------
    function resetStoredWard() {
        if (!/careViewDashboard/.test(window.location.hash || '')) { return; }
        try { window.localStorage.removeItem('selected_wards'); } catch (e) { /* storage blocked */ }
    }
    resetStoredWard();                                  // page opened directly on the Care View
    window.addEventListener('hashchange', resetStoredWard);   // registered before Angular's router listener

    // ---------- Ethiopian date next to "DD MMM YYYY" in the Care View ----------
    var MONTHS = {Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11};
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    // Gregorian date -> Ethiopian dd/mm/yyyy (day numbers from the Ethiopian era; same formula as the ward-list SQL)
    function ethiopian(y, m, d) {
        var days = Math.floor(Date.UTC(y, m, d) / 86400000) + 719528;   // = MySQL TO_DAYS(date)
        var t = days - 2796;
        var r = ((t % 1461) + 1461) % 1461;
        var n = (r % 365) + 365 * Math.floor(r / 1460);
        var year = 4 * Math.floor(t / 1461) + Math.floor(r / 365) - Math.floor(r / 1460);
        return pad(n % 30 + 1) + '/' + pad(Math.floor(n / 30) + 1) + '/' + year;
    }
    var DATE_RE = /\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})\b(?! \(EC )/g;
    function addEc(text) {
        return text.replace(DATE_RE, function (all, d, mon, y) {
            return all + ' (EC ' + ethiopian(+y, MONTHS[mon], +d) + ')';
        });
    }
    function onCareView() { return /careViewDashboard/.test(window.location.hash || ''); }
    function walk(root) {
        if (!root || !onCareView()) { return; }
        var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                var p = node.parentNode;
                if (!p || /^(SCRIPT|STYLE|TEXTAREA|INPUT|OPTION)$/.test(p.nodeName)) { return NodeFilter.FILTER_REJECT; }
                if (p.closest && p.closest('.bmh-cal-header, [contenteditable="true"]')) { return NodeFilter.FILTER_REJECT; }
                DATE_RE.lastIndex = 0;
                return DATE_RE.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
            }
        });
        var nodes = [];
        while (tw.nextNode()) { nodes.push(tw.currentNode); }
        nodes.forEach(function (node) {
            DATE_RE.lastIndex = 0;
            var next = addEc(node.nodeValue);
            if (next !== node.nodeValue) { node.nodeValue = next; }
        });
    }
    var pending = false;
    function schedule() {
        if (pending) { return; }
        pending = true;
        setTimeout(function () { pending = false; walk(document.body); }, 150);
    }
    function start() {
        if (!document.body) { return setTimeout(start, 200); }
        new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true, characterData: true});
        window.addEventListener('hashchange', schedule);
        schedule();
    }
    start();

    window.bmhCareView = {filterWards: filterWards, ethiopian: ethiopian, addEc: addEc, resetStoredWard: resetStoredWard};
})();
