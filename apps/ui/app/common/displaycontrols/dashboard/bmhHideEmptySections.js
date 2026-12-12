/*
 * BMH 2026-12-12: patient dashboard - hide sections that only say there is nothing to show
 * ("No Radiology Diagnostic Reports for this patient", "No referrals recorded for this patient.", ...).
 * A section is shown again as soon as real content appears in it (sections load their data after the page).
 */
(function () {
    'use strict';
    var EMPTY = /^(no|there (is|are) no|nothing)\b[^\n]{0,160}$/i;
    var KEEP = /known allerg|\bNKA\b|NKDA/i;      // "No Known Allergies" is clinical information: keep it
    var HIDDEN_CLASS = 'bmh-empty-section';

    function contentText(section) {
        var clone = section.cloneNode(true);
        // ignore the title, buttons and links (e.g. "Check Oviyam for Patient"), and hidden parts
        Array.prototype.forEach.call(
            clone.querySelectorAll('h2, h3.section-title, .section-title, button, a.button, .btn, [class*="button"], .ng-hide, script, style'),
            function (n) { if (n.parentNode) { n.parentNode.removeChild(n); } });
        return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function hasData(section) {
        // tables with data cells, list items, images, charts or form inputs mean the section is not empty
        return !!section.querySelector('td, li, img, canvas, svg:not(.fa):not([class*="icon"]), input, select, textarea, iframe');
    }

    function check(section) {
        var text = contentText(section);
        var empty = text.length > 0 && EMPTY.test(text) && !KEEP.test(text) && !hasData(section);
        var wrapper = section.parentNode;
        section.classList.toggle(HIDDEN_CLASS, empty);
        if (wrapper && wrapper.classList) { wrapper.classList.toggle(HIDDEN_CLASS + '-wrapper', empty); }
    }

    function scan() {
        var sections = document.querySelectorAll('.patient-dashboard section.dashboard-section');
        Array.prototype.forEach.call(sections, check);
    }

    var timer = null;
    function schedule() {
        if (timer) { return; }
        timer = setTimeout(function () { timer = null; scan(); }, 250);
    }

    function start() {
        if (!document.body) { return setTimeout(start, 200); }
        var style = document.createElement('style');
        style.textContent = '.patient-dashboard section.dashboard-section.' + HIDDEN_CLASS + '{display:none !important;}';
        document.head.appendChild(style);
        new MutationObserver(schedule).observe(document.body, {childList: true, subtree: true, characterData: true});
        schedule();
    }
    start();

    window.bmhHideEmptySections = {scan: scan, isEmptyText: function (t) { return EMPTY.test(t); }};
})();
