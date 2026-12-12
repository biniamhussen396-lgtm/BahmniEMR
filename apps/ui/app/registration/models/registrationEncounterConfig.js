'use strict';

Bahmni.Registration.RegistrationEncounterConfig = (function () {
    function RegistrationEncounterConfig (conceptData, encounterTypes, visitTypes) {
        this.conceptData = conceptData;
        this.encounterTypes = encounterTypes;
        this.visitTypes = visitTypes;
    }

    RegistrationEncounterConfig.prototype = {
        getVisitTypesAsArray: function () {
            var visitTypesArray = [];
            for (var name in this.visitTypes) {
                visitTypesArray.push({name: name, uuid: this.visitTypes[name]});
            }
            return visitTypesArray;
        },
        getDefaultVisitType: function (locationUuid) {
            var visitType = null;
            _.each(this.loginLocationToVisitTypeMap.results, function (result) {
                if (result.entity.uuid === locationUuid) {
                    visitType = result.mappings[0].name;
                }
            });
            return visitType;
        },
        // BMH 2026-12-12: visit type for the Central Triage flow. Never "the first visit type in the list":
        // that list is ordered by the server config, and its first entry ("Substance Rehab ward") was being
        // given to every central-triage patient. Order: a visit type named "Central Triage..." (the hospital
        // uses "Central Triage 11"), then the visit type mapped to the login location. null if neither exists.
        getCentralTriageVisitType: function (visitTypes, loginLocationUuid) {
            var list = visitTypes || this.getVisitTypesAsArray();
            var byName = _.find(list, function (vt) {
                return vt && vt.name && /^central triage\b/i.test(vt.name.trim());
            });
            if (byName) {
                return byName;
            }
            var mappedName = null;
            try { mappedName = loginLocationUuid ? this.getDefaultVisitType(loginLocationUuid) : null; } catch (e) { mappedName = null; }
            return (mappedName && _.find(list, function (vt) { return vt && vt.name === mappedName; })) || null;
        },
        getLocationUuidForVisitType: function (visitTypeUuid, visitTypeName) {
            if (!this.loginLocationToVisitTypeMap || !this.loginLocationToVisitTypeMap.results) {
                return null;
            }
            var results = this.loginLocationToVisitTypeMap.results || [];
            for (var i = 0; i < results.length; i++) {
                var entry = results[i];
                if (entry && entry.mappings) {
                    for (var j = 0; j < entry.mappings.length; j++) {
                        var m = entry.mappings[j];
                        if (m && (m.uuid === visitTypeUuid || (visitTypeName && m.name === visitTypeName))) {
                            return (entry.entity && entry.entity.uuid) || null;
                        }
                    }
                }
            }
            if (visitTypeName) {
                for (var k = 0; k < results.length; k++) {
                    if (results[k] && results[k].entity && results[k].entity.name === visitTypeName) {
                        return results[k].entity.uuid;
                    }
                }
            }
            return null;
        }
    };
    return RegistrationEncounterConfig;
})();
