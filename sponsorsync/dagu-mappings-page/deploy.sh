#!/bin/bash
# Deploys the Dagu Mappings page to the server's eAPTs and adds its tile to Bahmni Admin.
set -e
C=bahmni-standard-emr-eapts-1; R=/opt/emr/emr-eAPTs; HERE=$(cd "$(dirname "$0")" && pwd)
B=/opt/emr/backups/eapts-before-dagu-mappings-page-$(date +%Y%m%d-%H%M)
mkdir -p $B/eapts-ui $B/routes $B/modules
cp -p $R/modules/diagnoses.js $B/modules/ && cp -p $R/routes/index.js $B/routes/ && cp -p $R/eapts-ui/app.js $R/eapts-ui/index.html $B/eapts-ui/
echo "backup $B"
python3 $HERE/patch_ui.py $R
for f in modules/diagnoses.js routes/daguMappings.js routes/index.js eapts-ui/app.js eapts-ui/controllers/daguMappingsController.js; do docker exec $C node --check /app/$f; done; echo syntax-ok
python3 $HERE/add_admin_tile.py
docker restart $C >/dev/null; sleep 20; docker ps --filter name=$C --format '{{.Status}}'
set +e
for t in types dispensingUnits loginRules drugs sponsors paymentTypes patientTypes frequencyTypes administrations diagnosisTypes diagnosisNames; do
  printf '%-16s ' $t; curl -s -m 90 http://localhost:3005/eapts/dagu-mappings/$t | python3 -c "
import sys,json
try: d=json.load(sys.stdin)
except Exception as e: print('NOT JSON', e); sys.exit()
if 'types' in d: print(', '.join('%s=%d'%(t['key'],t['count']) for t in d['types'])); sys.exit()
rows=d.get('rows') or []
print('ok' if d.get('success') else 'FAIL '+str(d.get('error')), 'rows=%d'%len(rows), 'noDaguName=%d'%sum(1 for r in rows if not r.get('daguName') or r.get('daguMissing')), d.get('note') or '', ('| e.g. %s -> %s'%(rows[0].get('emrName'), rows[0].get('daguName')) if rows else ''))
"; done
for s in 'diagnosisTypes/search?side=openmrs&q=tinea' 'drugs/search?side=openmrs&q=ceftriax' 'drugs/search?side=dagu&q=ceftriax'; do
  printf '%-40s ' "$s"; curl -s -m 90 "http://localhost:3005/eapts/dagu-mappings/$s" | python3 -c "import sys,json; d=json.load(sys.stdin); print([r['name'] for r in d.get('results',[])][:3], d.get('error',''))"
done
curl -s -o /dev/null -w 'page %{http_code}\n' http://localhost:3005/eapts/views/daguMappings.html
curl -sk -o /dev/null -w 'admin config via proxy %{http_code}\n' https://localhost/bahmni_config/openmrs/apps/admin/extension.json
