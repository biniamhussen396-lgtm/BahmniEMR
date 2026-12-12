// InPatient app "Admitted" tab: only patients admitted to the selected (login) ward. A patient without a bed who was
// discharged after the admission (discharge saved in another visit) is not listed.
// A patient belongs to the ward of their current bed; an admitted patient without a bed yet belongs to the ward of
// their visit location. A ward includes its rooms (up to 3 levels below). Liaison logins that are not wards keep seeing all admitted patients.
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr')
const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const MODE = process.argv[2] || 'dry'
const PROP = 'emrapi.sqlSearch.admittedPatients'
const VALUE = `select distinct /* bmh 2026-12-12: admitted patients of the selected ward (bed ward, else visit ward) */
  concat_ws(' ', nullif(trim(pn.given_name), ''), nullif(trim(pn.middle_name), ''), nullif(trim(pn.family_name), '')) as name,
  pi.identifier as identifier,
  concat('', p.uuid) as uuid,
  concat('', v.uuid) as activeVisitUuid,
  'true' as hasBeenAdmitted
from visit v
join visit_attribute va on va.visit_id = v.visit_id and va.value_reference = 'Admitted' and va.voided = 0
join visit_attribute_type vat on vat.visit_attribute_type_id = va.attribute_type_id and vat.name = 'Admission Status'
join person p on p.person_id = v.patient_id and p.voided = 0
join person_name pn on pn.person_id = p.person_id and pn.voided = 0 and pn.preferred = 1
join patient_identifier pi on pi.patient_id = p.person_id and pi.voided = 0
join patient_identifier_type pit on pit.patient_identifier_type_id = pi.identifier_type
join global_property gp on gp.property = 'bahmni.primaryIdentifierType' and gp.property_value = pit.uuid
join location sel on sel.uuid = \${location_uuid}
left join bed_patient_assignment_map bpam on bpam.patient_id = v.patient_id and bpam.date_stopped is null and bpam.voided = 0
left join bed_location_map blm on blm.bed_id = bpam.bed_id
left join location wl on wl.location_id = coalesce(blm.location_id, v.location_id)
left join location wl1 on wl1.location_id = wl.parent_location
left join location wl2 on wl2.location_id = wl1.parent_location
left join location wl3 on wl3.location_id = wl2.parent_location
where v.date_stopped is null and v.voided = 0
  and (bpam.bed_patient_assignment_map_id is not null or not exists (
        select 1 from encounter d join encounter_type dt on dt.encounter_type_id = d.encounter_type and dt.name = 'DISCHARGE'
        where d.patient_id = v.patient_id and d.voided = 0
          and d.encounter_datetime >= (select max(a.encounter_datetime) from encounter a
                join encounter_type at2 on at2.encounter_type_id = a.encounter_type and at2.name = 'ADMISSION'
                where a.visit_id = v.visit_id and a.voided = 0)))
  and (sel.location_id in (wl.location_id, wl1.location_id, wl2.location_id, wl3.location_id)
       or exists (select 1 from location_tag_map ltm join location_tag lt on lt.location_tag_id = ltm.location_tag_id
                  where ltm.location_id = sel.location_id and lt.name = 'Liaison Schedule Location' and lt.retired = 0)
           and not exists (select 1 from location_tag_map ltm2 join location_tag lt2 on lt2.location_tag_id = ltm2.location_tag_id
                  where ltm2.location_id = sel.location_id and lt2.name = 'Admission Location' and lt2.retired = 0))
order by name;`
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
;(async () => {
  await emr.post(B + '/systemsetting', {})
  const gp = (j((await emr.get(B + '/systemsetting?q=' + PROP + '&v=custom:(uuid,property,value)')).body).results || []).find(x => x.property === PROP)
  if (!gp) { console.log('missing', PROP); return }
  if (gp.value === VALUE) console.log('already', PROP)
  else if (MODE === 'apply') { const r = await emr.post(B + '/systemsetting/' + gp.uuid, { value: VALUE }); console.log('updated', PROP, r.statusCode || r.status) }
  else console.log('would update', PROP)
  if (MODE !== 'apply') return
  const locs = j((await emr.get(B + '/location?tag=Admission Location&v=custom:(uuid,name)&limit=200')).body).results || []
  const out = []
  for (const l of locs) {
    const r = await emr.get(B + '/bahmnicore/sql?q=' + PROP + '&location_uuid=' + l.uuid)
    let rows; try { rows = JSON.parse(r.body) } catch (e) { rows = null }
    if (!Array.isArray(rows)) { out.push(l.name + ':ERR'); continue }
    if (rows.length) out.push(l.name + ':' + rows.length)
  }
  console.log('Admitted per ward:', out.join(', '))
})().catch(e => console.log('ERR', e.message))
