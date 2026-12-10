#!/bin/bash
HOST=/opt/emr/openelis-jsp
CTR=bahmni-standard-openelis-1
FILES='common/menuSelectListTemplate.jsp
analyzertestname/analyzerTestNameMenu.jsp
analyzertestname/analyzerTestName.jsp
analyzertestname/analyzerConfig.jsp
menu/masterListsTab/masterListsPageLeft.jsp
WEB-INF/tiles-defs.xml
WEB-INF/struts-globalOpenELIS.xml
common/menuTemplate.jsp
common/banner.jsp
WEB-INF/classes/MessageResources.properties
test/testMenuAdvanced.jsp
test/testMenu.jsp
test/test.jsp
test/inactiveTests.jsp
test/testHarmonizationAdmin.jsp
location/labLocationAdmin.jsp
location/locationSelect.jsp
location/labLocationList.jsp
transfer/sampleTransfer.jsp
payment/paymentStatus.jsp
payment/paymentGateAdmin.jsp
cost/testCostAdmin.jsp
cost/costSyncApi.jsp
admin/labOrderSyncAdmin.jsp
admin/labOrderSyncApi.jsp
WEB-INF/classes/SystemConfiguration.properties
dashboard/dashboardMaster.jsp
dashboard/samplesCollected.jsp
dashboard/samplesToCollect.jsp
dashboard/labDashboard.jsp
dashboard/testNameLookup.jsp
dashboard/saveStockOutNotice.jsp
dashboard/saveStockOutSelections.jsp
dashboard/getStockOutSelections.jsp
scripts/dashBoard/orders.js
dashboard/sendToBilling.jsp
dashboard/getPatientTestsAndCosts.jsp'
echo "=== per-file compare: host(custom) vs container(image) ==="
for f in $FILES; do
  hp="$HOST/$f"
  cp="/run/bahmni-lab/bahmni-lab/$f"
  if [ ! -f "$hp" ]; then echo "NOHOST  $f"; continue; fi
  if docker exec $CTR test -f "$cp" 2>/dev/null; then
    if diff -q "$hp" <(docker exec $CTR cat "$cp") >/dev/null 2>&1; then
      echo "SAME    $f"
    else
      echo "DIFF    $f"
    fi
  else
    echo "IMG-MISSING $f"
  fi
done
echo "=== java-custom on host ==="
ls -la /opt/emr/java-custom/us/mn/state/health/lims/dashboard/daoimpl/OrderPayment.class 2>&1
echo "=== conf files on host ==="
ls -la /opt/emr/bahmni-docker/bahmni-standard/*.conf 2>&1
echo "=== integration markers in IMAGE files ==="
docker exec $CTR grep -il 'machen\|uog\|boru\|eapt\|dagu' /run/bahmni-lab/bahmni-lab/pages/common/banner.jsp /run/bahmni-lab/bahmni-lab/pages/common/menuTemplate.jsp /run/bahmni-lab/bahmni-lab/pages/menu/masterListsTab/masterListsPageLeft.jsp /run/bahmni-lab/bahmni-lab/WEB-INF/struts-globalOpenELIS.xml /run/bahmni-lab/bahmni-lab/WEB-INF/tiles-defs.xml 2>&1 || echo none-found
echo "=== profiles ==="
grep -n 'COMPOSE_PROFILES' /opt/emr/bahmni-docker/bahmni-standard/.env
echo "=== compose config valid? ==="
cd /opt/emr/bahmni-docker/bahmni-standard && docker compose config -q 2>&1 | head -5 && echo CONFIG_OK
echo "=== recent py scripts ==="
find /home/bmh /opt/emr -maxdepth 3 -name '*.py' -mtime -1 2>/dev/null | head -20
