#!/bin/bash
OLD=selamsew/openelis:1.0.0-uog-1.0.5
NEW=selamsew/openelis:1.0.0-uog-1.0.5-boru
# Extract once per image into dirs (faster than repeated docker run)
mkdir -p /tmp/imgcmp/old /tmp/imgcmp/new
cid_old=$(docker create $OLD)
cid_new=$(docker create $NEW)
for f in pages/common/banner.jsp pages/common/menuTemplate.jsp pages/common/menuSelectListTemplate.jsp pages/menu/masterListsTab/masterListsPageLeft.jsp WEB-INF/struts-globalOpenELIS.xml WEB-INF/tiles-defs.xml pages/dashboard/labDashboard.jsp pages/dashboard/dashboardMaster.jsp; do
  mkdir -p "/tmp/imgcmp/old/$(dirname $f)" "/tmp/imgcmp/new/$(dirname $f)"
  docker cp "$cid_old:/run/bahmni-lab/bahmni-lab/$f" "/tmp/imgcmp/old/$f" 2>/dev/null || echo "OLD missing: $f"
  docker cp "$cid_new:/run/bahmni-lab/bahmni-lab/$f" "/tmp/imgcmp/new/$f" 2>/dev/null || echo "NEW missing: $f"
done
docker rm -f $cid_old $cid_new >/dev/null 2>&1
echo "=== OLD vs NEW diffs ==="
for f in pages/common/banner.jsp pages/common/menuTemplate.jsp pages/common/menuSelectListTemplate.jsp pages/menu/masterListsTab/masterListsPageLeft.jsp WEB-INF/struts-globalOpenELIS.xml WEB-INF/tiles-defs.xml pages/dashboard/labDashboard.jsp pages/dashboard/dashboardMaster.jsp; do
  if [ -f "/tmp/imgcmp/old/$f" ] && [ -f "/tmp/imgcmp/new/$f" ]; then
    if diff -q "/tmp/imgcmp/old/$f" "/tmp/imgcmp/new/$f" >/dev/null 2>&1; then
      echo "SAME $f"
    else
      echo "DIFF $f:"
      diff "/tmp/imgcmp/old/$f" "/tmp/imgcmp/new/$f" | head -40
    fi
  fi
done
echo "=== markers in NEW image ==="
grep -ril 'machen\|uog\|boru\|eapt\|dagu' /tmp/imgcmp/new/ 2>/dev/null || echo none-found
echo "=== DONE ==="
