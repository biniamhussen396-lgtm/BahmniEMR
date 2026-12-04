#!/bin/sh
set -e
CP=$(echo target/omod-build/lib/*.jar | tr ' ' ':')
javac --release 8 -cp "$CP" -d target/omod-build/classes \
    api/src/main/java/org/openmrs/module/admissionpaymentgate/AdmissionPaymentGateActivator.java \
    api/src/main/java/org/openmrs/module/admissionpaymentgate/aop/AdmissionDepositGuardAdvice.java
cp omod/src/main/resources/config.xml target/omod-build/classes/config.xml
cp omod/src/main/resources/moduleApplicationContext.xml target/omod-build/classes/moduleApplicationContext.xml
cd target/omod-build/classes
jar cf /work/target/admissionpaymentgate-1.0.0.omod .
ls -la /work/target/admissionpaymentgate-1.0.0.omod
