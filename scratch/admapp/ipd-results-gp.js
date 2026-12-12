// InPatient app: tabs listing admitted patients (in a bed in the login ward) whose lab / radiology / pathology
// results arrived in the last 48 hours. Creates or updates the three emrapi.sqlSearch.ipd* global properties.
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr')
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const MODE = process.argv[2] || 'dry'
const HOURS = 48
const PATH_DEPTS = "'Pathology Department', 'Histopathology Department'"
const pathologySet = `(SELECT cs.concept_id FROM concept_set cs JOIN concept_name dn ON dn.concept_id = cs.concept_set AND dn.voided = 0 AND dn.name IN (${PATH_DEPTS}))`
const KINDS = {
  'emrapi.sqlSearch.ipdPatientsWithLabResults': ['Lab Order', `AND o.concept_id NOT IN ${pathologySet}`, 'Lab results (excluding pathology) of admitted patients in this ward'],
  'emrapi.sqlSearch.ipdPatientsWithRadiologyResults': ['Radiology Order', '', 'Radiology results of admitted patients in this ward'],
  'emrapi.sqlSearch.ipdPatientsWithPathologyResults': ['Lab Order', `AND o.concept_id IN ${pathologySet}`, 'Pathology / histopathology results of admitted patients in this ward']
}
// Gregorian + Ethiopian date in local time (UTC+3), same as scratch/admapp/ipd-ecdates.js
function ecDate(d) {
  const t = `(to_days(${d}) - 2796)`
  const r = `mod(${t}, 1461)`
  const n = `(mod(${r}, 365) + 365 * floor(${r} / 1460))`
  const y = `(4 * floor(${t} / 1461) + floor(${r} / 365) - floor(${r} / 1460))`
  return `concat(lpad(mod(${n}, 30) + 1, 2, '0'), '/', lpad(floor(${n} / 30) + 1, 2, '0'), '/', ${y})`
}
function both(x) {
  const local = `convert_tz(${x}, '+00:00', '+03:00')`
  return `concat(date_format(${local}, '%d %b %Y %h:%i %p'), ' | EC ', ${ecDate(`date(${local})`)})`
}
const sql = (orderType, extra) => `select /* bmh 2026-12-12: InPatient result notifications. Patients in a bed of the login ward (or a room under it) whose ${orderType} results reached the EMR in the last ${HOURS} hours. Times shown in EAT (UTC+3). */
  concat_ws(' ', nullif(trim(pn.given_name), ''), nullif(trim(pn.middle_name), ''), nullif(trim(pn.family_name), '')) as name,
  pi.identifier as identifier,
  concat('', p.uuid) as uuid,
  concat('', v.uuid) as activeVisitUuid,
  'true' as hasBeenAdmitted,
  b.bed_number as Bed,
  bl.name as Room,
  res.n as Results,
  ${both('res.last_at')} as LastResult
from bed_patient_assignment_map bpam
join bed b on b.bed_id = bpam.bed_id
join bed_location_map blm on blm.bed_id = b.bed_id
join location bl on bl.location_id = blm.location_id
left join location bl1 on bl1.location_id = bl.parent_location
left join location bl2 on bl2.location_id = bl1.parent_location
left join location bl3 on bl3.location_id = bl2.parent_location
join location sel on sel.uuid = \${location_uuid}
join person p on p.person_id = bpam.patient_id and p.voided = 0
join person_name pn on pn.person_id = p.person_id and pn.voided = 0 and pn.preferred = 1
join patient_identifier pi on pi.patient_id = p.person_id and pi.voided = 0
join patient_identifier_type pit on pit.patient_identifier_type_id = pi.identifier_type
join global_property gp on gp.property = 'bahmni.primaryIdentifierType' and gp.property_value = pit.uuid
join visit v on v.visit_id = (select max(v2.visit_id) from visit v2 where v2.patient_id = bpam.patient_id and v2.date_stopped is null and v2.voided = 0)
join (
  select o.patient_id, count(distinct o.order_id) as n, max(ob.date_created) as last_at
  from bed_patient_assignment_map bp2
  join orders o on o.patient_id = bp2.patient_id and o.voided = 0
    and o.order_type_id = (select ot.order_type_id from order_type ot where ot.name = '${orderType}')
  join obs ob on ob.order_id = o.order_id and ob.voided = 0 and ob.date_created >= now() - interval ${HOURS} hour
  where bp2.date_stopped is null and bp2.voided = 0 ${extra}
  group by o.patient_id
) res on res.patient_id = bpam.patient_id
where bpam.date_stopped is null and bpam.voided = 0
  and sel.location_id in (bl.location_id, bl1.location_id, bl2.location_id, bl3.location_id)
order by res.last_at desc;`
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
;(async () => {
  if (MODE === 'print') { for (const [p, [ot, ex]] of Object.entries(KINDS)) console.log('@@' + p + '\n' + sql(ot, ex)); return }
  await emr.post(B + '/systemsetting', {})
  for (const [prop, [ot, extra, desc]] of Object.entries(KINDS)) {
    const value = sql(ot, extra)
    if (MODE === 'show') console.log('----', prop, '\n' + value)
    const r = j((await emr.get(B + '/systemsetting?q=' + prop + '&v=custom:(uuid,property,value)')).body).results || []
    const gp = r.find(x => x.property === prop)
    if (gp && gp.value === value) { console.log('same   ', prop); continue }
    if (MODE !== 'apply') { console.log(gp ? 'would update' : 'would create', prop); continue }
    const res = gp ? await emr.post(B + '/systemsetting/' + gp.uuid, { value })
                   : await emr.post(B + '/systemsetting', { property: prop, value, description: desc })
    console.log(gp ? 'updated' : 'created', prop, res.statusCode || res.status)
  }
  if (MODE === 'test') {
    const locs = j((await emr.get(B + '/location?tag=Admission Location&v=custom:(uuid,name)&limit=200')).body).results || []
    for (const prop of Object.keys(KINDS)) {
      let tot = 0, errs = 0, per = []
      for (const l of locs) {
        const r = await emr.get(B + '/bahmnicore/sql?q=' + prop + '&location_uuid=' + l.uuid)
        const rows = j(r.body)
        if (!Array.isArray(rows)) { errs++; if (errs < 3) console.log('ERR', prop, l.name, String(r.body).slice(0, 300)); continue }
        if (rows.length) per.push(l.name + ':' + rows.length)
        tot += rows.length
      }
      console.log(prop.replace('emrapi.sqlSearch.', ''), 'rows', tot, 'errors', errs, '|', per.join(', '))
    }
  }
})().catch(e => console.log('ERR', e.message))
