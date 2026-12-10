set -e
P=$(grep '^OPENMRS_DB_PASSWORD=' /opt/emr/bahmni-docker/bahmni-standard/.env | cut -d= -f2- | tr -d "'\"")
D=/opt/emr/backups; [ -w $D ] || D=$HOME/backups; mkdir -p $D
F=$D/openmrs-drug-concept-before-dagu-sync-$(date +%Y%m%d-%H%M).sql.gz
docker exec -e MYSQL_PWD="$P" bahmni-standard-openmrsdb-1 mysqldump -uopenmrs-user --single-transaction --no-tablespaces openmrs drug concept concept_name concept_description | gzip > $F
ls -l $F; zcat $F | grep -c "INSERT INTO"
