#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="$SCRIPT_DIR/target/omod-build"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/classes" "$BUILD_DIR/lib"

echo "Extracting OpenMRS & Spring API jars from bahmni-standard-openmrs-1..."
for jar_pattern in "openmrs-api-*.jar" "spring-aop-*.jar" "spring-beans-*.jar" "spring-context-*.jar" "spring-core-*.jar" "commons-logging-*.jar"; do
    docker cp "bahmni-standard-openmrs-1:/usr/local/tomcat/webapps/openmrs/WEB-INF/lib/$(docker exec bahmni-standard-openmrs-1 sh -c "basename /usr/local/tomcat/webapps/openmrs/WEB-INF/lib/$jar_pattern | head -n 1")" "$BUILD_DIR/lib/" 2>/dev/null || true
done

CP=$(find "$BUILD_DIR/lib" -name "*.jar" | tr '\n' ':')

echo "Compiling Java sources with JDK 8..."
javac -source 1.8 -target 1.8 -cp "$CP" -d "$BUILD_DIR/classes" \
    "$SCRIPT_DIR/api/src/main/java/org/openmrs/module/admissionpaymentgate/AdmissionPaymentGateActivator.java" \
    "$SCRIPT_DIR/api/src/main/java/org/openmrs/module/admissionpaymentgate/aop/AdmissionDepositGuardAdvice.java"

cp "$SCRIPT_DIR/omod/src/main/resources/config.xml" "$BUILD_DIR/classes/config.xml"
cp "$SCRIPT_DIR/omod/src/main/resources/moduleApplicationContext.xml" "$BUILD_DIR/classes/moduleApplicationContext.xml"

OMOD_OUT="$SCRIPT_DIR/target/admissionpaymentgate-1.0.0.omod"
(cd "$BUILD_DIR/classes" && jar cf "$OMOD_OUT" .)
echo "Built $OMOD_OUT"
