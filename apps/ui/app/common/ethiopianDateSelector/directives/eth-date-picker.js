'use strict';

/**
 * eth-date-picker: Ethiopian calendar for an existing <input type="date" ng-model="...">.
 *
 *   <input type="date" eth-date-picker ng-model="treatment.effectiveStartDate" min="..." max="..." required>
 *
 * The original input stays in the form (visually hidden) and keeps the Gregorian value,
 * so ng-model, date-converter, min/max/required validation and saving are unchanged.
 * A text field with the Ethiopian picker (jQuery Calendars, ethiopian/am) is shown instead,
 * with the Gregorian date as a hint underneath. If the calendar library is missing the
 * native date input is left as it is.
 */
angular.module('bahmni.common.ethiopianDateSelector').directive('ethDatePicker', ['ethiopianGregorianService', function (ethiopianGregorianService) {
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Ethiopian "dd/mm/yyyy" -> ISO "yyyy-mm-dd" (Gregorian), or null.
    var ethToIso = function (eth) {
        var m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(eth || '');
        if (!m || +m[2] < 1 || +m[2] > 13 || +m[1] < 1 || +m[1] > 30) {
            return null;
        }
        var g = ethiopianGregorianService.ethToGreg(+m[1] + '/' + +m[2] + '/' + m[3]); // mm/dd/yyyy
        var p = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(g || '');
        return p ? p[3] + '-' + pad(+p[1]) + '-' + pad(+p[2]) : null;
    };

    // Model value (Date or date string) -> ISO "yyyy-mm-dd", or null.
    var toIso = function (v) {
        if (!v) {
            return null;
        }
        if (v instanceof Date) {
            return isNaN(v.getTime()) ? null : v.getFullYear() + '-' + pad(v.getMonth() + 1) + '-' + pad(v.getDate());
        }
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
        if (m) {
            return m[1] + '-' + m[2] + '-' + m[3];
        }
        var d = new Date(v);
        return isNaN(d.getTime()) ? null : toIso(d);
    };

    var gregHint = function (iso) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
        return m ? +m[3] + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] + ' (GC)' : '';
    };

    return {
        restrict: 'A',
        require: 'ngModel',
        link: function (scope, element, attrs, ngModel) {
            if (!window.jQuery || !jQuery.calendars || !jQuery.fn.calendarsPicker) {
                return;
            }
            var calendar = jQuery.calendars.instance('ethiopian', 'am');
            var wrap = jQuery('<span class="eth-dp"></span>');
            var row = jQuery('<span class="eth-dp-row"></span>');
            var text = jQuery('<input type="text" class="eth-dp-input" autocomplete="off" placeholder="ቀን/ወር/ዓ.ም  dd/mm/yyyy">');
            var icon = jQuery('<button type="button" class="eth-dp-icon" tabindex="-1" title="የኢትዮጵያ ዘመን አቆጣጠር (Ethiopian calendar)"><i class="fa fa-calendar"></i></button>');
            var hint = jQuery('<span class="eth-dp-hint"></span>');
            var native = jQuery(element[0]);

            if (attrs.id) {
                text.attr('id', attrs.id + '-eth');
            }
            native.addClass('eth-dp-native').attr('tabindex', '-1').attr('aria-hidden', 'true');
            native.after(wrap);
            row.append(text).append(icon);
            wrap.append(row).append(hint);

            var setFromModel = function () {
                var iso = toIso(ngModel.$modelValue) || toIso(native.val());
                var eth = iso ? ethiopianGregorianService.gregToEth(iso) : '';
                if (document.activeElement !== text[0] && text.val() !== (eth || '')) {
                    text.val(eth || '');
                }
                hint.text(gregHint(iso));
                text.toggleClass('illegalValue', ngModel.$invalid && (ngModel.$dirty || !!text.val()));
            };

            var commit = function (iso) {
                var apply = function () {
                    native.val(iso || '');
                    ngModel.$setViewValue(iso || '');
                    ngModel.$setTouched();
                };
                var phase = scope.$root && scope.$root.$$phase;
                if (phase === '$apply' || phase === '$digest') {
                    apply();
                } else {
                    scope.$apply(apply);
                }
                hint.text(gregHint(iso));
            };

            text.calendarsPicker({
                calendar: calendar,
                dateFormat: 'dd/mm/yyyy',
                yearRange: 'c-100:c+20',
                showOtherMonths: true,
                selectOtherMonths: true,
                showTrigger: null,
                holidays: (Bahmni.Common.EthiopianDateSelector.constants || {}).holidays,
                onShow: function (picker) {
                    picker.css('z-index', 100000);
                },
                onSelect: function (dates) {
                    if (!dates || !dates[0]) {
                        commit(null);
                        return;
                    }
                    var d = dates[0];
                    var eth = pad(d.day()) + '/' + pad(d.month()) + '/' + d.year();
                    text.val(eth);
                    commit(ethToIso(eth));
                }
            });

            var limit = function (option, value) {
                var iso = toIso(value);
                var eth = iso ? ethiopianGregorianService.gregToEth(iso) : null;
                try {
                    text.calendarsPicker('option', option, eth ? calendar.parseDate('dd/mm/yyyy', eth) : null);
                } catch (e) { /* bad limit: ignore */ }
            };
            attrs.$observe('min', function (v) { limit('minDate', v); });
            attrs.$observe('max', function (v) { limit('maxDate', v); });

            icon.on('click', function () {
                if (!text.prop('disabled')) {
                    text.calendarsPicker('show');
                }
            });
            text.on('change blur', function () {
                var v = jQuery.trim(text.val());
                if (!v) {
                    commit(null);
                    return;
                }
                var iso = ethToIso(v);
                if (iso) {
                    commit(iso);
                } else {
                    text.addClass('illegalValue');
                    hint.text('Use dd/mm/yyyy (Ethiopian)');
                }
            });

            scope.$watch(function () { return ngModel.$modelValue; }, setFromModel);
            scope.$watch(function () { return ngModel.$invalid; }, setFromModel);
            scope.$watch(function () {
                return (native.prop('disabled') ? 'd' : '') + (native.prop('readOnly') ? 'r' : '');
            }, function (state) {
                text.prop('disabled', state.indexOf('d') !== -1);
                text.prop('readOnly', state.indexOf('r') !== -1);
                icon.prop('disabled', state !== '');
            });

            scope.$on('$destroy', function () {
                try { text.calendarsPicker('destroy'); } catch (e) { /* already gone */ }
                wrap.remove();
            });
        }
    };
}]);
