#!/bin/bash
set -e
CTR=bahmni-standard-openelis-1
mkdir -p /tmp/imgfiles
# image-built files (inside container)
docker cp $CTR:/run/bahmni-lab/bahmni-lab/pages/menu/masterListsTab/masterListsPageLeft.jsp /tmp/imgfiles/img_masterListsPageLeft.jsp
docker cp $CTR:/run/bahmni-lab/bahmni-lab/pages/common/banner.jsp /tmp/imgfiles/img_banner.jsp
docker cp $CTR:/run/bahmni-lab/bahmni-lab/pages/common/menuTemplate.jsp /tmp/imgfiles/img_menuTemplate.jsp
docker cp $CTR:/run/bahmni-lab/bahmni-lab/pages/common/menuSelectListTemplate.jsp /tmp/imgfiles/img_menuSelectListTemplate.jsp
docker cp $CTR:/run/bahmni-lab/bahmni-lab/WEB-INF/struts-globalOpenELIS.xml /tmp/imgfiles/img_struts.xml
docker cp $CTR:/run/bahmni-lab/bahmni-lab/WEB-INF/tiles-defs.xml /tmp/imgfiles/img_tiles.xml
# host custom files (what mounts would restore)
cp /opt/emr/openelis-jsp/menu/masterListsTab/masterListsPageLeft.jsp /tmp/imgfiles/host_masterListsPageLeft.jsp
cp /opt/emr/openelis-jsp/common/banner.jsp /tmp/imgfiles/host_banner.jsp
cp /opt/emr/openelis-jsp/common/menuTemplate.jsp /tmp/imgfiles/host_menuTemplate.jsp
cp /opt/emr/openelis-jsp/common/menuSelectListTemplate.jsp /tmp/imgfiles/host_menuSelectListTemplate.jsp 2>/dev/null || echo "host menuSelectListTemplate MISSING"
cp /opt/emr/openelis-jsp/struts-globalOpenELIS.xml /tmp/imgfiles/host_struts.xml 2>/dev/null || echo "host struts MISSING"
cp /opt/emr/openelis-jsp/tiles-defs.xml /tmp/imgfiles/host_tiles.xml 2>/dev/null || echo "host tiles MISSING"
chmod -R a+r /tmp/imgfiles
echo "=== host files present? ==="
ls -la /opt/emr/openelis-jsp/*.xml /opt/emr/openelis-jsp/common/*.jsp 2>&1 | head -20
echo "=== IMAGE struts: action paths NOT in HOST struts ==="
diff <(grep -o 'path="[^"]*"' /tmp/imgfiles/host_struts.xml | sort -u) <(grep -o 'path="[^"]*"' /tmp/imgfiles/img_struts.xml | sort -u) || true
echo "=== IMAGE tiles: definitions NOT in HOST tiles ==="
diff <(grep -o 'name="[^"]*"' /tmp/imgfiles/host_tiles.xml | sort -u) <(grep -o 'name="[^"]*"' /tmp/imgfiles/img_tiles.xml | sort -u) || true
echo "=== IMAGE masterLists: link actions NOT in HOST masterLists ==="
diff <(grep -o 'action="/[A-Za-z]*"' /tmp/imgfiles/host_masterListsPageLeft.jsp | sort -u) <(grep -o 'action="/[A-Za-z]*"' /tmp/imgfiles/img_masterListsPageLeft.jsp | sort -u) || true
echo "=== IMAGE masterLists: visible <li> text lines ==="
grep -n '<li>' -A3 /tmp/imgfiles/img_masterListsPageLeft.jsp | grep -v 'html:link action' | grep -E '^\d+[-:]\s*[A-Za-z][^<]*$' | head -30
echo "=== IMAGE banner: hrefs/onclick ==="
grep -oE '(href|onclick)=\"[^\"]*\"' /tmp/imgfiles/img_banner.jsp | sort -u | head -30
echo "=== done ==="
