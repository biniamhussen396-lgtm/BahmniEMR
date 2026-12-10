#!/bin/bash
echo "=== POST dummy login: response content (error?) ==="
curl -sk -o /tmp/loginresp.html -w "code=%{http_code}\n" --max-time 10 -X POST -d "loginName=admin&password=wrongpass&sub=Submit" https://localhost/openelis/ValidateLogin.do
grep -oiE 'invalid|incorrect|error|not found|failed|exception' /tmp/loginresp.html | sort | uniq -c | head
echo ""
echo "=== struts /Validate mapping ==="
docker exec bahmni-standard-openelis-1 grep -n 'path="/Validate"' -A6 /run/bahmni-lab/bahmni-lab/WEB-INF/struts-config.xml | head -20
echo ""
echo "=== user tables in DB ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -t -c "select tablename from pg_tables where schemaname='public' and (tablename like '%user%' or tablename like '%login%');"
echo ""
echo "=== login names ==="
docker exec bahmni-standard-openelisdb-1 psql -U clinlims -d clinlims -t -c "select login_name, is_active from login_user limit 12;" 2>&1 | head -15
echo ""
echo "=== session timeout (image conf) ==="
docker exec bahmni-standard-openelis-1 sh -c "grep -rn 'session-timeout' /run/bahmni-lab/bahmni-lab/WEB-INF/web.xml /usr/local/tomcat/conf/web.xml 2>/dev/null | head -4"
echo ""
echo "=== sessionKeepAlive.jsp in image? ==="
docker exec bahmni-standard-openelis-1 sh -c "ls -la /run/bahmni-lab/bahmni-lab/pages/common/ | grep -i keepalive; find /run/bahmni-lab -name 'sessionKeepAlive*' 2>/dev/null | head -3"
echo ""
echo "=== remote samplesCollected head 16 ==="
head -16 /opt/emr/openelis-jsp/dashboard/samplesCollected.jsp
echo ""
echo "=== remote samplesCollected Ajax usage ==="
grep -c 'new Ajax.Request' /opt/emr/openelis-jsp/dashboard/samplesCollected.jsp
grep -n 'new Ajax.Request' /opt/emr/openelis-jsp/dashboard/samplesCollected.jsp | head -5
echo "=== DONE ==="
