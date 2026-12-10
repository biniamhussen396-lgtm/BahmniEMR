C=bahmni-standard-emr-eapts-1
docker exec -u 0 $C rm -f /app/sp4tmp.js; docker cp /tmp/sp4.js $C:/tmp/sp4tmp.js
docker cp /tmp/spsync.js $C:/tmp/spsync.js; docker cp /tmp/sponsors.json $C:/tmp/sponsors.json
docker exec -w /app $C node /tmp/spsync.js $ARGS
docker cp $C:/tmp/sponsor_sync_log.json /tmp/drugcheck/sponsor_sync_log.json 2>/dev/null; true
