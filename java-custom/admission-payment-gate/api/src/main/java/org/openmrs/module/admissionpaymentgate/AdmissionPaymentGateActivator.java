package org.openmrs.module.admissionpaymentgate;

import org.apache.commons.logging.Log;
import org.apache.commons.logging.LogFactory;
import org.openmrs.module.BaseModuleActivator;

public class AdmissionPaymentGateActivator extends BaseModuleActivator {
    private static final Log log = LogFactory.getLog(AdmissionPaymentGateActivator.class);

    @Override
    public void started() {
        log.info("Bahmni Admission Payment Gate Module started");
    }

    @Override
    public void stopped() {
        log.info("Bahmni Admission Payment Gate Module stopped");
    }
}
