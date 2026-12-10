#!/bin/bash
echo "=== md5: remote host JSPs vs what container serves ==="
md5sum /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp /opt/emr/openelis-jsp/dashboard/labDashboard.jsp /opt/emr/openelis-jsp/common/banner.jsp /opt/emr/openelis-jsp/dashboard/orders.js /opt/emr/openelis-jsp/common/menuTemplate.jsp 2>&1
echo "=== does remote labDashboard.jsp have auth check? ==="
grep -n 'LoginPage.do\|authUsd' /opt/emr/openelis-jsp/dashboard/labDashboard.jsp | head -5
echo "=== does remote samplesToCollect.jsp have auth check? ==="
grep -n 'LoginPage.do\|authUsd' /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp | head -5
echo "=== script/resource status codes (no session needed) ==="
for u in \
  /openelis/scripts/jquery-1.8.0.min.js \
  /openelis/scripts/dashBoard/orders.js \
  /openelis/scripts/dashBoard/createGrid.js \
  /openelis/scripts/utils.js \
  /openelis/scripts/JsBarcode.all.min.js \
  /openelis/scripts/slickgrid/slick.grid.js \
  /openelis/scripts/menu/superfish.js \
  /openelis/css/menu.css \
  /openelis/css/openElisCore.css \
  /openelis/images/openelis_logo.png \
  /openelis/pages/dashboard/sendToBilling.jsp?action=checkOdooConfirmed \
  /openelis/ajaxQueryXML?provider=OrderedTestsPopulateProvider \
  ; do
  code=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 10 "https://localhost$u")
  echo "$code $u"
done
echo "=== login form action ==="
curl -sk --max-time 10 https://localhost/openelis/LoginPage.do | grep -oE '<form[^>]*action="[^"]*"' | head -3
echo "=== proxy rules 215-226 ==="
docker exec bahmni-standard-proxy-1 sed -n '215,226p' /usr/local/apache2/conf/bahmni-proxy.conf
echo "=== console-critical: does remote STC jsp reference Ajax/prototype? ==="
grep -n 'prototype.js\|Ajax =\|var Ajax\|window.Ajax' /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp | head
grep -n 'prototype' /opt/emr/openelis-jsp/dashboard/labDashboard.jsp | head
echo "=== DONE ==="
