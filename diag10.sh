#!/bin/bash
echo "=== proxy rules 195-245 ==="
docker exec bahmni-standard-proxy-1 sed -n '195,245p' /usr/local/apache2/conf/bahmni-proxy.conf
echo ""
echo "=== LoginPage.do GET ==="
curl -sk -o /tmp/loginpage.html -w "code=%{http_code} redirect=%{redirect_url}\n" --max-time 10 https://localhost/openelis/LoginPage.do
grep -oE '<form[^>]*action="[^"]*"' /tmp/loginpage.html | head -3
grep -c 'name="login"' /tmp/loginpage.html
echo ""
echo "=== POST ValidateLogin.do (dummy creds) ==="
curl -sk -o /tmp/postval.html -w "code=%{http_code} redirect=%{redirect_url}\n" --max-time 10 -X POST -d "login=admin&password=wrongpass" https://localhost/openelis/ValidateLogin.do
head -c 300 /tmp/postval.html | tr -d '\n' | head -c 300
echo ""
echo ""
echo "=== GET ValidateLogin.do ==="
curl -sk -o /dev/null -w "code=%{http_code} redirect=%{redirect_url}\n" --max-time 10 https://localhost/openelis/ValidateLogin.do
echo ""
echo "=== sessionKeepAlive.jsp ==="
curl -sk -o /dev/null -w "code=%{http_code}\n" --max-time 10 https://localhost/openelis/pages/common/sessionKeepAlive.jsp
echo ""
echo "=== md5 remote files ==="
md5sum /opt/emr/openelis-jsp/common/banner.jsp /opt/emr/openelis-jsp/dashboard/labDashboard.jsp /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp /opt/emr/openelis-jsp/dashboard/samplesCollected.jsp 2>&1
echo ""
echo "=== remote STC: evaluatedSampleIdsJson defined? ==="
grep -n 'evaluatedSampleIdsJson\|sentToBillingSampleIdsJson\|confirmedSampleIdsJson' /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp | head -8
echo ""
echo "=== remote STC: todayStats defined before showStats? ==="
grep -n 'todayStats' /opt/emr/openelis-jsp/dashboard/samplesToCollect.jsp | head -8
echo ""
echo "=== remote labDashboard/samplesCollected: auth check? ==="
grep -c 'LoginPage.do' /opt/emr/openelis-jsp/dashboard/labDashboard.jsp /opt/emr/openelis-jsp/dashboard/samplesCollected.jsp
echo ""
echo "=== recent openelis login logins (last 20 lines mentioning login) ==="
docker logs bahmni-standard-openelis-1 --tail 300 2>&1 | grep -i 'login\|ValidateLogin' | tail -10
echo "=== DONE ==="
