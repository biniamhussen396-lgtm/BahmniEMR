package org.openmrs.module.admissionpaymentgate.aop;

import org.aopalliance.intercept.MethodInterceptor;
import org.aopalliance.intercept.MethodInvocation;
import org.openmrs.Encounter;
import org.openmrs.Obs;
import org.openmrs.Order;
import org.openmrs.Patient;
import org.openmrs.Visit;
import org.openmrs.VisitAttribute;
import org.openmrs.api.APIException;
import org.openmrs.api.context.Context;
import org.springframework.aop.MethodBeforeAdvice;

import java.lang.reflect.Method;
import java.util.List;

public class AdmissionDepositGuardAdvice implements MethodBeforeAdvice {

    private static final String PAYMENT_STATUS_ATTR_NAME = "Admission Payment Status";
    private static final String EXHAUSTED_VALUE = "EXHAUSTED";

    @Override
    public void before(Method method, Object[] args, Object target) throws Throwable {
        if (args == null || args.length == 0) {
            return;
        }
        String methodName = method.getName();
        if ("saveOrder".equals(methodName) && args[0] instanceof Order) {
            Order order = (Order) args[0];
            // Allow discontinuing/stopping orders even when exhausted; block new orders
            if (order.getOrderId() == null && order.getAction() != Order.Action.DISCONTINUE) {
                checkVisitDepositNotExhausted(order.getPatient(), order.getEncounter());
            }
        } else if ("saveObs".equals(methodName) && args[0] instanceof Obs) {
            Obs obs = (Obs) args[0];
            if (obs.getObsId() == null && isVitalOrRestrictedClinicalObs(obs)) {
                Patient patient = obs.getPerson() instanceof Patient
                        ? (Patient) obs.getPerson()
                        : (obs.getPerson() != null ? Context.getPatientService().getPatient(obs.getPerson().getPersonId()) : null);
                checkVisitDepositNotExhausted(patient, obs.getEncounter());
            }
        }
    }

    private boolean isVitalOrRestrictedClinicalObs(Obs obs) {
        if (obs.getConcept() == null || obs.getConcept().getName() == null) {
            return false;
        }
        String name = obs.getConcept().getName().getName().toLowerCase();
        return name.contains("vital")
                || name.contains("temperature")
                || name.contains("pulse")
                || name.contains("blood pressure")
                || name.contains("systolic")
                || name.contains("diastolic")
                || name.contains("respiratory rate")
                || name.contains("spo2")
                || name.contains("oxygen saturation")
                || name.contains("weight")
                || name.contains("height");
    }

    private void checkVisitDepositNotExhausted(Patient patient, Encounter encounter) {
        Visit visit = (encounter != null) ? encounter.getVisit() : null;
        if (visit == null && patient != null) {
            List<Visit> activeVisits = Context.getVisitService().getActiveVisitsByPatient(patient);
            if (activeVisits != null && !activeVisits.isEmpty()) {
                visit = activeVisits.get(0);
            }
        }
        if (visit == null) {
            return;
        }
        for (VisitAttribute attr : visit.getActiveAttributes()) {
            if (attr.getAttributeType() != null
                    && PAYMENT_STATUS_ATTR_NAME.equalsIgnoreCase(attr.getAttributeType().getName())
                    && EXHAUSTED_VALUE.equalsIgnoreCase(String.valueOf(attr.getValue()))) {
                throw new APIException(
                        "ADMISSION_DEPOSIT_EXHAUSTED: Patient's inpatient admission deposit is exhausted (remaining balance <= 0). Please top up the deposit in Odoo before adding new orders, medications, procedures, or vital signs."
                );
            }
        }
    }
}
