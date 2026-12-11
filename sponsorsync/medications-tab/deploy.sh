#!/bin/bash
# Medications tab: Dagu-only drug search, stock flags, layout. Run on bmh-server from the folder holding these files.
set -e
cd "$(dirname "$0")"
UI=/opt/emr/apps/ui/app
EA=/opt/emr/emr-eAPTs
B=/opt/emr/backups/medtab-before-stock-$(date +%Y%m%d-%H%M)
mkdir -p $B/ui $B/eapts
for f in clinical/consultation/controllers/addTreatmentController.js clinical/consultation/views/treatmentSections/addTreatment.html \
         common/services/drugCatalogService.js common/ui-helper/directives/bahmniAutocomplete.js clinical/index.html; do
  mkdir -p $B/ui/$(dirname $f); cp -p $UI/$f $B/ui/$f
done
cp -p $EA/routes/index.js $B/eapts/index.js
echo "backup: $B"

# eAPTs route
cp drugStock.js $EA/routes/drugStock.js.new && mv -f $EA/routes/drugStock.js.new $EA/routes/drugStock.js
if ! grep -q "require('./drugStock')" $EA/routes/index.js; then
  python3 - "$EA/routes/index.js" <<'P'
import sys
p = sys.argv[1]; s = open(p).read()
anchor = "router.use('/dagu-mappings', require('./daguMappings'))"
if s.count(anchor) != 1: raise SystemExit('anchor not found in routes/index.js')
s = s.replace(anchor, anchor + "\nrouter.use('/drug-stock', require('./drugStock'))")
open(p + '.new', 'w').write(s)
P
  mv -f $EA/routes/index.js.new $EA/routes/index.js
fi

# Bahmni UI
python3 patch_medtab.py $UI
cp eapts-medications.css $UI/styles/eapts-medications.css
echo deployed
