const winston = require('winston');
const path = require('path');
const fs = require('fs');
const mappingSync = require('../services/mappingSync');

const configPath = path.resolve(__dirname, '../location-mapping.json');
const selectedInstitutionPath = path.resolve(__dirname, '../selected-institution.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function loadSelectedInstitution() {
  try {
    const data = fs.readFileSync(selectedInstitutionPath, 'utf8');
    const parsed = JSON.parse(data);
    if (parsed.institutionId) return parsed.institutionId;
  } catch (e) {}
  return null;
}

function loadLocationConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    winston.warn('Failed to load location-mapping.json, using defaults: ' + e.message);
    return {
      defaultInstitutionId: '8f560c88-dd90-4443-9d3e-afd1d6460bb1',
      locationInstitutionMap: {},
      loginLocationMapping: [],
    };
  }
}

function matchNameInConfig(rawName, config) {
  if (!rawName) return null;
  const trimmed = String(rawName).trim();
  const { locationInstitutionMap = {}, loginLocationMapping = [] } = config;

  // Exact match
  if (locationInstitutionMap[trimmed]) return locationInstitutionMap[trimmed];

  // Case-insensitive exact match
  const lower = trimmed.toLowerCase();
  for (const [k, v] of Object.entries(locationInstitutionMap)) {
    if (k.toLowerCase() === lower) return v;
  }

  // Known Dagu rowguid passed directly
  if (UUID_RE.test(trimmed)) {
    const knownDaguIds = new Set(Object.values(locationInstitutionMap));
    if (knownDaguIds.has(trimmed)) return trimmed;
  }

  // Keyword rule match
  const upper = trimmed.toUpperCase();
  for (const rule of loginLocationMapping) {
    if (!rule.keywords || !rule.dispUnit) continue;
    for (const kw of rule.keywords) {
      if (upper.includes(String(kw).toUpperCase())) {
        return locationInstitutionMap[rule.dispUnit] || null;
      }
    }
  }
  return null;
}

function resolveInstitutionId(locationName, explicitDispensingUnit) {
  const config = loadLocationConfig();
  const defaultId = config.defaultInstitutionId || '8f560c88-dd90-4443-9d3e-afd1d6460bb1';

  // 1. Per-order / explicit dispensing unit from "Order Drug -> Dispensing Unit"
  if (explicitDispensingUnit) {
    const fromExplicit = matchNameInConfig(explicitDispensingUnit, config);
    if (fromExplicit) return fromExplicit;
  }

  // 2. Encounter / login location from OpenMRS
  if (locationName) {
    const fromLoc = matchNameInConfig(locationName, config);
    if (fromLoc) return fromLoc;
  }

  // 3. Fallback to saved default institution in selected-institution.json
  return loadSelectedInstitution() || defaultId;
}

function resolveInstitutionName(institutionId) {
  const config = loadLocationConfig();
  for (const [name, uuid] of Object.entries(config.locationInstitutionMap || {})) {
    if (uuid === institutionId) return name;
  }
  const sel = (() => {
    try { return JSON.parse(fs.readFileSync(selectedInstitutionPath, 'utf8')); } catch (e) { return null; }
  })();
  if (sel && sel.institutionId === institutionId && sel.name) return sel.name;
  return institutionId;
}

function parseAdditionalNote(rawNote) {
  const result = { text: '', dispensingUnit: '' };
  if (!rawNote || typeof rawNote !== 'string') return result;
  const trimmed = rawNote.trim();
  if (!trimmed) return result;

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj.dispensingUnit && typeof obj.dispensingUnit === 'string') {
        result.dispensingUnit = obj.dispensingUnit.trim();
      } else if (obj.dispensingUnit && obj.dispensingUnit.name) {
        result.dispensingUnit = String(obj.dispensingUnit.name).trim();
      }
      const parts = [];
      if (obj.instructions) parts.push(String(obj.instructions).trim());
      if (obj.additionalInstructions) parts.push(String(obj.additionalInstructions).trim());
      if (obj.morningDose || obj.afternoonDose || obj.eveningDose) {
        const varParts = [];
        if (obj.morningDose) varParts.push(`Morning: ${obj.morningDose}`);
        if (obj.afternoonDose) varParts.push(`Afternoon: ${obj.afternoonDose}`);
        if (obj.eveningDose) varParts.push(`Evening: ${obj.eveningDose}`);
        if (varParts.length) parts.push('Variable Dose: ' + varParts.join(', '));
      }
      result.text = parts.filter(Boolean).join('; ');
      return result;
    } catch (e) {
      // fall through to legacy comma-separated string handling
    }
  }

  const duMatch = trimmed.match(/DU:([^,}]+)/i);
  if (duMatch && duMatch[1]) {
    result.dispensingUnit = duMatch[1].trim();
  }
  const clean = trimmed
    .replace(/[`~@#$%^&*()_|+\=?;'"<>\{\}\[\]\\\/]/gi, ' ')
    .replace(/DU:[^,]+,?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  result.text = clean;
  return result;
}

function computeQuantity(row) {
  const rawQty = Number(row.quantity);
  const rawDose = Number(row.dose);
  const strengthMatch = row.strength !== undefined && row.strength !== null
    ? String(row.strength).match(/(\d+(?:\.\d+)?)/)
    : null;
  const strengthNum = strengthMatch ? Number(strengthMatch[1]) : 1;

  if (Number.isFinite(rawQty) && rawQty > 0) {
    if (Number.isFinite(rawDose) && rawDose > 0 && rawQty >= rawDose) {
      const calc = rawQty / rawDose;
      if (Number.isFinite(calc) && calc >= 1) return Math.round(calc);
    }
    if (strengthNum > 1 && rawQty >= strengthNum) {
      return Math.ceil(rawQty / strengthNum);
    }
    return Math.max(1, Math.round(rawQty));
  }
  return 1;
}

function computeDurationDays(row) {
  const dur = Number(row.numberOfDuration) || 1;
  if (row.duration_units === 53629) return dur * 7;
  if (row.duration_units === 53588) return dur * 30;
  return dur;
}

// Dagu requires a phone number: fall back to a placeholder when the patient has none
const DEFAULT_PHONE = '0900000000';
function normalizePhone(raw) {
  const p = String(raw == null ? '' : raw).trim();
  return p ? p : DEFAULT_PHONE;
}

// Dagu age must be 1-120 with ageType Years | Months | Days.
// Under 1 year -> Months; under 1 month -> Days.
function computeDaguAge(birthdate, now = new Date()) {
  const b = new Date(birthdate);
  if (isNaN(b.getTime()) || b > now) return null;
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  if (months >= 12) return { age: Math.min(Math.floor(months / 12), 120), ageType: 'Years' };
  if (months >= 1) return { age: months, ageType: 'Months' };
  const days = Math.floor((now - b) / 86400000);
  return { age: Math.max(days, 1), ageType: 'Days' };
}

async function applyDaguAges(sendData) {
  const emr = require('./emr');
  for (const item of sendData) {
    const pt = item && item.patient;
    if (!pt || !pt.rowGuid) continue;
    try {
      const birthdate = await emr.getPatientBirthdate(pt.rowGuid);
      const a = birthdate ? computeDaguAge(birthdate) : null;
      winston.info('[eAPTs age] patient=' + pt.rowGuid + ' birthdate=' + birthdate + ' -> ' + (a ? a.age + ' ' + a.ageType : 'unchanged ' + pt.age + ' ' + pt.ageType) + ' phone=' + pt.phoneNumber);
      if (a) { pt.age = a.age; pt.ageType = a.ageType; }
    } catch (e) {
      winston.warn('Age lookup failed for ' + pt.rowGuid + ': ' + e.message);
    }
  }
  return sendData;
}

function mappingRequest(emrData, options = {}) {
  return new Promise((resolve) => {
    const sendData = [];
    const mapCfg = mappingSync.getMappingConfig();
    const defaults = mapCfg.defaults || {};

    const removeDuplicateJSON = (arr) => {
      const uniqueArray = [];
      for (const item of arr) {
        const s = JSON.stringify(item);
        if (!uniqueArray.some((obj) => JSON.stringify(obj) === s)) {
          uniqueArray.push(item);
        }
      }
      return uniqueArray;
    };

    for (const key in emrData) {
      const rows = emrData[key];
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const head = rows[0];
      const gender = head.sex === 'M' ? 'Male' : head.sex === 'F' ? 'Female' : 'Other';

      const PrescriptionDetails = [];
      const DiagnosisDetail = [];
      const unmappedDiagNames = [];
      let orderDispensingUnit = options.dispensingUnit || '';

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const parsedNote = parseAdditionalNote(row.additionalNote);
        if (!orderDispensingUnit && parsedNote.dispensingUnit) {
          orderDispensingUnit = parsedNote.dispensingUnit;
        }

        const exists = PrescriptionDetails.some((item) => item.orderNumber === row.orderNumber);
        if (!exists && UUID_RE.test(String(row.itemUnitId || '').trim())) {
          const mappedAdmin = mappingSync.getMappedOrFallback(
            mapCfg.administrations,
            row.administrationId,
            defaults.administrationUuid || '63394b68-2cbd-49af-b359-b9bba3f07e52'
          );
          const mappedFreq = mappingSync.getMappedOrFallback(
            mapCfg.frequencyTypes,
            row.frequencyTypeId,
            defaults.frequencyTypeUuid || '44bead48-74a0-4107-a09d-e52be2c25803'
          );

          PrescriptionDetails.push({
            numberOfDuration: computeDurationDays(row),
            administrationId: mappedAdmin,
            frequencyTypeId: mappedFreq,
            itemUnitId: String(row.itemUnitId).trim(),
            quantity: computeQuantity(row),
            orderNumber: row.orderNumber,
            additionalNote: parsedNote.text || '',
          });
        }

        if (row.diagnosises && String(row.diagnosises).trim() !== '') {
          const diagUuids = String(row.diagnosises).split('#').map(s => s.trim()).filter(Boolean);
          const diagNameList = row.diagnosis_names ? String(row.diagnosis_names).split('#').map(s => s.trim()) : [];
          diagUuids.forEach((dUuid, idx) => {
            const mappedDiag = mapCfg.diagnosisTypes && mapCfg.diagnosisTypes[dUuid];
            if (mappedDiag && mappedDiag.daguRowguid && UUID_RE.test(mappedDiag.daguRowguid)) {
              DiagnosisDetail.push({
                diagnosisTypeId: mappedDiag.daguRowguid,
                additionalInfo: row.additionalInfo && !String(row.additionalInfo).startsWith('#') ? row.additionalInfo : '',
              });
            } else if (diagNameList[idx]) {
              unmappedDiagNames.push(diagNameList[idx]);
            }
          });
        }
      }

      if (unmappedDiagNames.length > 0 && PrescriptionDetails.length > 0) {
        const diagNote = 'Dx: ' + Array.from(new Set(unmappedDiagNames)).join(', ');
        PrescriptionDetails[0].additionalNote = PrescriptionDetails[0].additionalNote
          ? `${PrescriptionDetails[0].additionalNote} | ${diagNote}`
          : diagNote;
      }

      const institutionId = resolveInstitutionId(head.location_name, orderDispensingUnit);

      // Patient Type: check INPATIENT care_setting / visit_type or explicit patientTypeId
      const isInpatient = String(head.care_setting || '').toUpperCase() === 'INPATIENT' ||
        String(head.visit_type || '').toUpperCase().includes('IPD') ||
        String(head.visit_type || '').toUpperCase().includes('INPATIENT');
      const rawPatientType = isInpatient ? '1bd1a227-3f8c-4879-88ec-8f3b9c2692d3' : head.patientTypeId;
      const patientTypeId = mappingSync.getMappedOrFallback(
        mapCfg.patientTypes,
        rawPatientType,
        defaults.patientTypeUuid || 'c5129e01-02b6-44e5-8386-7f5c5a7f9266'
      );

      // Payment Type: map OpenMRS concept UUID (By Cash/Free/Credit/CBHI) to Dagu common.payment_type
      const paymentTypeId = mappingSync.getMappedOrFallback(
        mapCfg.paymentTypes,
        head.paymentType,
        defaults.paymentTypeUuid || 'b25e8721-4d82-49e7-8c4e-0b6667eab8aa'
      );

      const rawWoreda = String(head.woredaId || '').trim();
      const woredaId = UUID_RE.test(rawWoreda) ? rawWoreda : null;

      sendData.push({
        prescriber: {
          firstName: head.prescriber_firstName || 'Doctor',
          middleName: head.prescriber_middleName || '',
          lastName: head.prescriber_lastName || '',
          qualification: head.prescriber_role != null ? head.prescriber_role : 'Doctor',
          registrationNumber: head.prescriber_registrationNumber || '',
          rowGuid: head.prescriber_rowGuid,
        },
        patient: {
          paymentTypeId,
          sponsorName: head.sponsorName || '',
          patientTypeId,
          firstName: head.firstName || 'Unknown',
          middleName: head.middleName || 'N/A',
          lastName: head.lastName || 'N/A',
          phoneNumber: normalizePhone(head.phoneNumber),
          age: Number.isFinite(Number(head.age)) ? Number(head.age) : 0,
          ageType: 'Years',
          weight: Number(head.weight) || 0,
          sex: gender,
          houseNumber: head.houseNumber || '',
          cardNumber: head.cardNumber || '',
          rowGuid: head.patient_rowGuid,
          woredaId,
        },
        prescriptionDetails: PrescriptionDetails,
        rowGuid: head.rowGuid,
        institutionId,
        prescriptionDiagnosis: removeDuplicateJSON(DiagnosisDetail),
        prescriptionDate: head.prescriptionDate,
        _meta: {
          dispensingUnitName: resolveInstitutionName(institutionId),
          patientName: [head.firstName, head.middleName, head.lastName].filter(Boolean).join(' '),
          cardNumber: head.cardNumber || '',
          drugNames: rows.map(r => r.drug_name).filter(Boolean)
        }
      });
    }

    return resolve(applyDaguAges(sendData));
  });
}

module.exports.mappingRequest = mappingRequest;
module.exports.resolveInstitutionId = resolveInstitutionId;
module.exports.resolveInstitutionName = resolveInstitutionName;
module.exports.computeDaguAge = computeDaguAge;
module.exports.normalizePhone = normalizePhone;
