#!/bin/bash
echo "=== struts action/global-forward for LabDashboard ==="
docker exec bahmni-standard-openelis-1 sh -c "grep -n 'path=\"/LabDashboard\"' /run/bahmni-lab/bahmni-lab/WEB-INF/*.xml"
echo ""
echo "=== global-forwards mentioning LabDashboard ==="
docker exec bahmni-standard-openelis-1 sh -c "grep -n -B2 -A2 'LabDashboard' /run/bahmni-lab/bahmni-lab/WEB-INF/struts-config.xml | head -30"
echo ""
echo "=== who defines LabDashboard action (all xml) ==="
docker exec bahmni-standard-openelis-1 sh -c "grep -rn 'action path=\"/LabDashboard\"\\|forward name=.*LabDashboard' /run/bahmni-lab/bahmni-lab/WEB-INF/ | head -10"
echo ""
echo "=== remote STC file: auth check present? (should be 0 before patch) ==="
grep -c 'LoginPage.do' /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp || true
grep -c 'window.Ajax' /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp || true
echo ""
echo "=== remote compose backups available (pre-integration?) ==="
ls -la /opt/emr/bahmni-docker/bahmni-standard/docker-compose.yml* 2>&1
echo ""
echo "=== original pre-integration compose: had sessionKeepAlive mount? ==="
for f in /opt/emr/bahmni-docker/bahmni-standard/docker-compose.yml.bak*; do
  echo "-- $f"
  grep -c 'sessionKeepAlive' "$f" 2>/dev/null || true
done
echo "=== DONE ==="
