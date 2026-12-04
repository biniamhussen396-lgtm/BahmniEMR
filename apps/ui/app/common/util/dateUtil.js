'use strict';

const clientTimeDisplayFormat = Bahmni.Common.Constants.clientTimeDisplayFormat;
const clientDateDisplayFormat = Bahmni.Common.Constants.clientDateDisplayFormat;

Bahmni.Common.Util.DateUtil = {
    diffInDays: function (dateFrom, dateTo) {
        return Math.floor((this.parse(dateTo) - this.parse(dateFrom)) / (60 * 1000 * 60 * 24));
    },

    diffInMinutes: function (dateFrom, dateTo) {
        return moment(dateTo).diff(moment(dateFrom), 'minutes');
    },

    diffInSeconds: function (dateFrom, dateTo) {
        return moment(dateFrom).diff(moment(dateTo), 'seconds');
    },

    isInvalid: function (date) {
        return date == "Invalid Date";
    },

    diffInDaysRegardlessOfTime: function (dateFrom, dateTo) {
        var from = new Date(dateFrom);
        var to = new Date(dateTo);
        from.setHours(0, 0, 0, 0);
        to.setHours(0, 0, 0, 0);
        return Math.floor((to - from) / (60 * 1000 * 60 * 24));
    },

    addSeconds: function (date, seconds) {
        return moment(date).add(seconds, 'seconds').toDate();
    },

    addMinutes: function (date, minutes) {
        return this.addSeconds(date, minutes * 60);
    },

    addDays: function (date, days) {
        return moment(date).add(days, 'day').toDate();
    },
    addMonths: function (date, months) {
        return moment(date).add(months, 'month').toDate();
    },
    addYears: function (date, years) {
        return moment(date).add(years, 'year').toDate();
    },

    subtractSeconds: function (date, seconds) {
        if (!seconds) return date;
        return moment(date).subtract(seconds, 'seconds').toDate();
    },
    subtractDays: function (date, days) {
        if (!days) return date;
        return this.addDays(date, -1 * days);
    },
    subtractISOWeekDays: function (date, days) {
        if (days == null) {
            return moment(date).isoWeekday();
        }
        return moment(date).isoWeekday() >= days ? moment(date).isoWeekday() - days
            : 7 + moment(date).isoWeekday() - days;
    },
    subtractMonths: function (date, months) {
        if (!months) return date;
        return this.addMonths(date, -1 * months);
    },
    subtractYears: function (date, years) {
        if (!years) return date;
        return this.addYears(date, -1 * years);
    },

    createDays: function (startDate, endDate) {
        var startDate = this.getDate(startDate);
        var endDate = this.getDate(endDate);
        var numberOfDays = this.diffInDays(startDate, endDate);
        var days = [];
        for (var i = 0; i <= numberOfDays; i++) {
            days.push({dayNumber: i + 1, date: this.addDays(startDate, i)});
        }
        return days;
    },

    getDayNumber: function (referenceDate, date) {
        return this.diffInDays(this.getDate(referenceDate), this.getDate(date)) + 1;
    },

    getDateWithoutTime: function (datetime) {
        return datetime ? moment(datetime).format("YYYY-MM-DD") : null;
    },

    getDateInMonthsAndYears: function (date, format) {
        var format = format || "MMM YYYY";
        var dateRepresentation = isNaN(Number(date)) ? date : Number(date);
        if (!moment(dateRepresentation).isValid()) {
            return date;
        }
        return dateRepresentation ? moment(dateRepresentation).format(format) : null;
    },

    formatDateWithTime: function (datetime) {
        var dateRepresentation = isNaN(Number(datetime)) ? datetime : Number(datetime);
        if (!moment(dateRepresentation).isValid()) {
            return datetime;
        }
        return dateRepresentation ? moment(dateRepresentation).format(clientDateDisplayFormat + " " + clientTimeDisplayFormat) : null;
    },

    formatDateWithoutTime: function (dateTime) {
        var dateRepresentation = isNaN(Number(dateTime)) ? dateTime : Number(dateTime);
        if (!moment(dateRepresentation).isValid()) {
            return dateTime;
        }
        return dateRepresentation ? moment(dateRepresentation).format(clientDateDisplayFormat) : null;
    },

    formatDateWithoutTimeToLocal: function (dateTime) {
        var dateRepresentation = isNaN(Number(dateTime)) ? dateTime : Number(dateTime);
        if (!moment(dateRepresentation).isValid()) {
            return dateTime;
        }
        return dateRepresentation ? moment.utc(dateTime).local().format(clientDateDisplayFormat) : null;
    },

    formatDateInStrictMode: function (date) {
        var dateRepresentation = isNaN(Number(date)) ? date : Number(date);
        if (moment(dateRepresentation, 'YYYY-MM-DD', true).isValid()) {
            return moment(dateRepresentation).format(clientDateDisplayFormat);
        }
        if (moment(dateRepresentation, 'YYYY-MM-DDTHH:mm:ss.SSSZZ', true).isValid()) {
            return moment(dateRepresentation).format(clientDateDisplayFormat);
        }
        return date;
    },

    formatTime: function (dateTime) {
        var dateRepresentation = isNaN(Number(dateTime)) ? dateTime : Number(dateTime);
        if (!moment(dateRepresentation).isValid()) {
            return dateTime;
        }
        return dateRepresentation ? moment(dateRepresentation).format(clientTimeDisplayFormat) : null;
    },

    formatTimeToLocal: function (dateTime) {
        var dateRepresentation = isNaN(Number(dateTime)) ? dateTime : Number(dateTime);
        if (!moment(dateRepresentation).isValid()) {
            return dateTime;
        }
        return dateRepresentation ? moment.utc(dateTime).local().format(clientTimeDisplayFormat) : null;
    },

    getDate: function (dateTime) {
        return moment(this.parse(dateTime)).startOf('day').toDate();
    },

    parse: function (dateString) {
        return dateString ? moment(dateString).toDate() : null;
    },

    parseDatetime: function (dateTimeString) {
        return dateTimeString ? moment(dateTimeString) : null;
    },

    serverOffset: 0,

    setServerDateTime: function (serverDateStr) {
        if (!serverDateStr) return;
        var serverTime = new Date(serverDateStr).getTime();
        if (!isNaN(serverTime)) {
            this.serverOffset = serverTime - Date.now();
        }
    },

    now: function () {
        var offset = this.serverOffset || 0;
        return new Date(Date.now() + offset);
    },

    toEthiopian: function (dateInput) {
        var d = dateInput ? new Date(dateInput) : this.now();
        if (isNaN(d.getTime())) return null;
        var JD_EPOCH_OFFSET = 1723856;
        var a = Math.floor((14 - (d.getMonth() + 1)) / 12);
        var y = d.getFullYear() + 4800 - a;
        var m = (d.getMonth() + 1) + 12 * a - 3;
        var jdn = d.getDate() + Math.floor((153 * m + 2) / 5) + 365 * y +
            Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
        var r = (jdn - JD_EPOCH_OFFSET) % 1461;
        var n = (r % 365) + 365 * Math.floor(r / 1460);
        var ethYear = 4 * Math.floor((jdn - JD_EPOCH_OFFSET) / 1461) +
            Math.floor(r / 365) - Math.floor(r / 1460);
        var ethMonth = Math.floor(n / 30) + 1;
        var ethDay = (n % 30) + 1;
        var monthsAm = ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜ"];
        var daysAm = ["እሑድ", "ሰኞ", "ማክሰኞ", "ረቡዕ", "ሐሙስ", "ዓርብ", "ቅዳሜ"];
        var dd = ethDay < 10 ? '0' + ethDay : '' + ethDay;
        var mm = ethMonth < 10 ? '0' + ethMonth : '' + ethMonth;
        return {
            year: ethYear,
            month: ethMonth,
            day: ethDay,
            monthName: monthsAm[ethMonth - 1] || '',
            dayName: daysAm[d.getDay()],
            formatted: dd + '/' + mm + '/' + ethYear,
            textual: (monthsAm[ethMonth - 1] || '') + ' ' + ethDay + ', ' + ethYear + ' ዓ.ም'
        };
    },

    today: function () {
        return this.getDate(this.now());
    },
    endOfToday: function () {
        return moment(this.parse(this.now())).endOf('day').toDate();
    },

    getDateWithoutHours: function (dateString) {
        return moment(dateString).toDate().setHours(0, 0, 0, 0);
    },

    getDateTimeWithoutSeconds: function (dateString) {
        return moment(dateString).toDate().setSeconds(0, 0);
    },

    isSameDateTime: function (date1, date2) {
        if (date1 == null || date2 == null) {
            return false;
        }
        var dateOne = this.parse(date1);
        var dateTwo = this.parse(date2);
        return dateOne.getTime() == dateTwo.getTime();
    },

    isBeforeDate: function (date1, date2) {
        return moment(date1).isBefore(moment(date2));
    },
    isSameDate: function (date1, date2) {
        if (date1 == null || date2 == null) {
            return false;
        }
        var dateOne = this.parse(date1);
        var dateTwo = this.parse(date2);
        return dateOne.getFullYear() === dateTwo.getFullYear() &&
            dateOne.getMonth() === dateTwo.getMonth() &&
            dateOne.getDate() === dateTwo.getDate();
    },

    diffInYearsMonthsDays: function (dateFrom, dateTo) {
        dateFrom = this.parse(dateFrom);
        dateTo = this.parse(dateTo);

        var from = {
            d: dateFrom.getDate(),
            m: dateFrom.getMonth(),
            y: dateFrom.getFullYear()
        };

        var to = {
            d: dateTo.getDate(),
            m: dateTo.getMonth(),
            y: dateTo.getFullYear()
        };

        var age = {
            d: 0,
            m: 0,
            y: 0
        };

        var daysFebruary = (from.y % 4 === 0 && from.y % 100 !== 0) || from.y % 400 === 0 ? 29 : 28;
        var daysInMonths = [31, daysFebruary, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        age.y = to.y - from.y;
        age.m = to.m - from.m;

        if (from.m > to.m) {
            age.y = age.y - 1;
            age.m = to.m - from.m + 12;
        }
        age.d = to.d - from.d;

        if (from.d > to.d) {
            age.m = age.m - 1;

            if (from.m == to.m) {
                age.y = age.y - 1;
                age.m = age.m + 12;
            }
            age.d = to.d - from.d + daysInMonths[parseInt(from.m)];
        }
        return {
            days: age.d,
            months: age.m,
            years: age.y
        };
    },

    convertToUnits: function (minutes) {
        var allUnits = {"Years": 365 * 24 * 60, "Months": 30 * 24 * 60, "Weeks": 7 * 24 * 60, "Days": 24 * 60, "Hours": 60, "Minutes": 1};

        var durationRepresentation = function (value, unitName, unitValueInMinutes) {
            return {"value": value, "unitName": unitName, "unitValueInMinutes": unitValueInMinutes, "allUnits": allUnits };
        };

        for (var unitName in allUnits) {
            var unitValueInMinutes = allUnits[unitName];
            if (minutes || minutes !== 0) {
                if (minutes >= unitValueInMinutes && minutes % unitValueInMinutes === 0) {
                    return durationRepresentation(minutes / unitValueInMinutes, unitName, unitValueInMinutes);
                }
            }
        }
        return durationRepresentation(undefined, undefined, undefined);
    },

    getEndDateFromDuration: function (dateFrom, value, unit) {
        dateFrom = this.parse(dateFrom);
        var from = {
            h: dateFrom.getHours(),
            d: dateFrom.getDate(),
            m: dateFrom.getMonth(),
            y: dateFrom.getFullYear()
        };
        var to = new Date(from.y, from.m, from.d, from.h);

        if (unit === "Months") {
            to.setMonth(from.m + value);
        } else if (unit === "Weeks") {
            to.setDate(from.d + (value * 7));
        } else if (unit === "Days") {
            to.setDate(from.d + value);
        } else if (unit === "Hours") {
            to.setHours(from.h + value);
        }
        return to;
    },

    parseLongDateToServerFormat: function (longDate) {
        return longDate ? moment(longDate).format("YYYY-MM-DDTHH:mm:ss.SSSZZ") : null;
    },

    parseServerDateToDate: function (longDate) {
        return longDate ? moment(longDate, "YYYY-MM-DDTHH:mm:ss.SSSZZ").toDate() : null;
    },
    getDateTimeInSpecifiedFormat: function (date, format) {
        return date ? moment(date).format(format) : null;
    },
    getISOString: function (date) {
        return date ? moment(date).toDate().toISOString() : null;
    },
    isBeforeTime: function (time, otherTime) {
        return moment(time, clientTimeDisplayFormat).format('YYYY-MM-DD');
    },
    getWeekStartDate: function (date, startOfWeek) {
        var daysToBeSubtracted = this.subtractISOWeekDays(date, startOfWeek);
        return moment(date).subtract(daysToBeSubtracted, 'days').toDate();
    },
    getWeekEndDate: function (weekStartDate) {
        return moment(weekStartDate).add(6, 'days').toDate();
    },

    parseTimeMinutes: function (timeVal) {
        if (!timeVal) {
            return null;
        }
        if (timeVal instanceof Date) {
            return isNaN(timeVal.getTime()) ? null : (timeVal.getHours() * 60 + timeVal.getMinutes());
        }
        if (typeof timeVal === 'string') {
            var m = timeVal.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
            if (m) {
                var h = parseInt(m[1], 10);
                var min = parseInt(m[2], 10);
                var mer = m[3] ? m[3].toLowerCase() : null;
                if (mer === 'pm' && h < 12) h += 12;
                if (mer === 'am' && h === 12) h = 0;
                if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
                    return h * 60 + min;
                }
            }
        }
        return null;
    },

    formatTimeHHmm: function (timeVal) {
        var mins = this.parseTimeMinutes(timeVal);
        if (mins === null) {
            return "";
        }
        var h = Math.floor(mins / 60);
        var m = mins % 60;
        return (h < 10 ? '0' + h : '' + h) + ':' + (m < 10 ? '0' + m : '' + m);
    },

    hasDateTimeRange: function (range) {
        return !!(range && (range.fromDate || range.toDate || range.fromTime || range.toTime));
    },

    toTimestampMs: function (ts) {
        if (ts === null || ts === undefined || ts === '') {
            return null;
        }
        if (typeof ts === 'number') {
            return isFinite(ts) ? ts : null;
        }
        if (ts instanceof Date) {
            return isNaN(ts.getTime()) ? null : ts.getTime();
        }
        if (typeof ts === 'string' && /^\d{10,13}$/.test(ts.trim())) {
            var num = Number(ts.trim());
            return isFinite(num) ? num : null;
        }
        if (typeof moment !== 'undefined') {
            var m = moment(ts);
            if (m.isValid()) {
                return m.valueOf();
            }
        }
        var d = new Date(ts);
        return isNaN(d.getTime()) ? null : d.getTime();
    },

    isTimestampInRange: function (ts, range) {
        if (!this.hasDateTimeRange(range)) {
            return true;
        }
        var t = this.toTimestampMs(ts);
        if (t === null) {
            return false;
        }
        var parseLocalDay = function (val) {
            if (!val) return null;
            if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
            var d = new Date(val);
            return isNaN(d.getTime()) ? null : d;
        };
        var fromD = parseLocalDay(range.fromDate);
        var toD = parseLocalDay(range.toDate);
        var fromMin = this.parseTimeMinutes(range.fromTime);
        var toMin = this.parseTimeMinutes(range.toTime);

        if (fromD) {
            var startMs = new Date(
                fromD.getFullYear(), fromD.getMonth(), fromD.getDate(),
                fromMin !== null ? Math.floor(fromMin / 60) : 0,
                fromMin !== null ? fromMin % 60 : 0, 0, 0
            ).getTime();
            if (t < startMs) {
                return false;
            }
        }
        if (toD) {
            var endMs = new Date(
                toD.getFullYear(), toD.getMonth(), toD.getDate(),
                toMin !== null ? Math.floor(toMin / 60) : 23,
                toMin !== null ? toMin % 60 : 59, 59, 999
            ).getTime();
            if (t > endMs) {
                return false;
            }
        }

        var obsDate = new Date(t);
        var obsMin = obsDate.getHours() * 60 + obsDate.getMinutes();

        if (!fromD && !toD) {
            if (fromMin !== null && toMin !== null) {
                return fromMin <= toMin ? (obsMin >= fromMin && obsMin <= toMin) : (obsMin >= fromMin || obsMin <= toMin);
            }
            if (fromMin !== null) {
                return obsMin >= fromMin;
            }
            if (toMin !== null) {
                return obsMin <= toMin;
            }
        } else if (fromD && !toD && toMin !== null) {
            if (fromMin !== null) {
                return fromMin <= toMin ? (obsMin >= fromMin && obsMin <= toMin) : (obsMin >= fromMin || obsMin <= toMin);
            }
            return obsMin <= toMin;
        } else if (!fromD && toD && fromMin !== null) {
            return obsMin >= fromMin;
        }
        return true;
    }
};
// Automatically synchronize DateUtil with server date and time on load
(function () {
    if (typeof window !== 'undefined' && typeof window.XMLHttpRequest !== 'undefined') {
        try {
            var xhr = new XMLHttpRequest();
            xhr.open('GET', '/cgi-bin/systemdate', true);
            xhr.onreadystatechange = function () {
                if (xhr.readyState === 4 && xhr.status === 200) {
                    try {
                        var data = JSON.parse(xhr.responseText);
                        if (data && data.date) {
                            Bahmni.Common.Util.DateUtil.setServerDateTime(data.date);
                        }
                    } catch (e) {}
                }
            };
            xhr.send();
        } catch (e) {}
    }
})();
