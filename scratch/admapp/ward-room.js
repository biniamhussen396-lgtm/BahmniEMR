// Care View (bahmni ipd module) counts only beds that sit in a ROOM under a ward. Wards whose beds are mapped to the
// ward location itself (Labor Ward, Eye Comp ward) showed 0 patients. Create "<ward> Room" under such a ward;
// the shell script then moves the ward's own bed mappings into that room.
require('dotenv').config({ path: '/app/.env' })
const emr = require('/app/modules/emr'); const B = 'http://openmrs:8080/openmrs/ws/rest/v1'
const WARDS = process.argv.slice(2)
const ADMISSION_TAG = '9f79d118-4449-4c6e-845c-58b61d70c0bc'
const j = (b) => { try { return typeof b === 'string' ? JSON.parse(b || '{}') : (b || {}) } catch (e) { return {} } }
;(async () => {
  await emr.post(B + '/systemsetting', {})
  for (const uuid of WARDS) {
    const ward = j((await emr.get(B + '/location/' + uuid + '?v=custom:(uuid,name,retired,childLocations:(uuid,name,retired))')).body)
    if (!ward.uuid) { console.log('MISSING', uuid); continue }
    const name = ward.name + ' Room'
    let room = (ward.childLocations || []).find(c => c.name === name && !c.retired)
    if (!room) {
      const r = await emr.post(B + '/location', { name, description: 'Beds of ' + ward.name + ' (Care View needs beds inside a room)', parentLocation: ward.uuid, tags: [ADMISSION_TAG] })
      room = j(r.body); console.log('created', name, r.statusCode || r.status)
    } else console.log('exists ', name)
    console.log('ROOM', ward.uuid, room.uuid)
  }
})().catch(e => console.log('ERR', e.message))
