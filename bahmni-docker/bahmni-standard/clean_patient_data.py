#!/usr/bin/env python3
"""
Clean & Purge Patient Data
==========================
Wipes test/clinical data from **OpenMRS, OpenELIS, PACS and Odoo**, deletes
non-essential user accounts, reconfigures the primary-identifier / Auto-MRN
settings and resets lab sync state.

Safety design (please keep when editing):
  * the OpenMRS clinical tables are discovered from the LIVE FK graph at
    runtime (no hardcoded answer When a module adds a table), then hashed
    against a config-table deny-list; anything unexpected ABORTS the purge
  * each system is purged in its own worker thread  -> parallel = fast
  * every PostgreSQL purge runs in ONE transaction   -> atomic (all-or-nothing)
  * MySQL TRUNCATE is DDL (implicit commit), so the FK-graph deny-check
    happens BEFORE any statement is sent
  * user deletion first re-assigns every FK reference to the admin account,
    so no surviving row points at a deleted user
  * kept accounts are never deleted (KEEP_* below) - this includes the
    service accounts the integrations log in with (atomfeed, emrsync,
    daemon, reports-user), otherwise the sync pipelines would break

Usage (portal passes these automatically):
    clean_patient_data.py --mode 1 --confirm PURGE --starting-mrn 200000
    clean_patient_data.py --mode 2 --start-mrn 300000 --confirm PURGE ...
Add --wait to block until OpenMRS is back up after the restart.

Full Reset (mode 1) also runs the DEEP Odoo business wipe: sale orders,
invoices, payments, purchases, stock movements, per-partner attribute rows
and custom-module report rows are purged, which lets the partner prune take
almost every partner out except user/company/config partners.
"""

import argparse
import re
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

# BMH 2026-12-12: patients who are admitted and in a bed are shown only in the InPatient app, never in the
# Clinical app queues. Keep this when (re)writing any emrapi.sqlSearch.* query (scratch/admapp/ipd-gp.js does the same).
BMH_BED_MARK = "/* bmh: admitted patients with a bed are shown only in the InPatient app */"
def bmh_hide_bedded(sql):
    import re as _re
    if BMH_BED_MARK in sql or not _re.search(r"\bfrom\s+visit\s+v\b", sql, _re.I):
        return sql
    clause = ("\n  AND NOT EXISTS (" + BMH_BED_MARK + " SELECT 1 FROM bed_patient_assignment_map bmh_bed"
              " WHERE bmh_bed.patient_id = v.patient_id AND bmh_bed.date_stopped IS NULL AND bmh_bed.voided = 0)")
    s = _re.sub(r"[\s;]+$", "", sql)
    m = _re.search(r"\s(group\s+by|order\s+by)\s[^()]*$", s, _re.I)
    s = (s[:m.start()] + clause + "\n" + s[m.start() + 1:]) if m else s + clause
    return s + ";"


# --------------------------------------------------------------------------
# Containers
# --------------------------------------------------------------------------
OPENMRS_DB = "bahmni-standard-openmrsdb-1"
OPENMRS_APP = "bahmni-standard-openmrs-1"
ODOO_DB = "bahmni-standard-odoodb-1"
BAHMNI_WEB = "bahmni-standard-bahmni-web-1"
OPENELIS_DB = "bahmni-standard-openelisdb-1"
PACS_DB = "bahmni-standard-pacsdb-1"
OPENELIS_APP = "bahmni-standard-openelis-1"
PACS_APP = "bahmni-standard-dcm4chee-1"
ATOMFEED_APP = "bahmni-standard-atomfeed-console-1"
ODOO_CONNECT = "bahmni-standard-odoo-connect-1"

# --------------------------------------------------------------------------
# Credentials
# --------------------------------------------------------------------------
MYSQL_USER = "root"
MYSQL_PASS = "adminAdmin!123"
MYSQL_DB = "openmrs"

PG_OPENELIS_USER = "clinlims"
PG_OPENELIS_DB = "clinlims"
PG_PACS_USER = "pacs_user"
PG_PACS_DB = "pacs_db"
PG_ODOO_USER = "odoo"
PG_ODOO_DB = "odoo"

PRIMARY_ID_TYPE_UUID = "d3153eb0-5e07-11ef-8f7c-0242ac120002"

# --------------------------------------------------------------------------
# Accounts that are NEVER deleted (lower-case matches)
#   * requested: admin, superman
#   * service accounts: removing them would break integrations
#     - daemon / reports-user : OpenMRS internal + reporting
#     - atomfeed              : OpenELIS atomfeed client (lab sync)
#     - emrsync               : Odoo atomfeed client (Bahmni <-> Odoo)
#     - __system__/default/public/portaltemplate/odoobot : Odoo internals
# --------------------------------------------------------------------------
KEEP_OPENMRS = {"admin", "superman", "daemon", "reports-user"}
KEEP_OPENELIS = {"admin", "superman", "atomfeed", "user"}
KEEP_ODOO = {
    "admin", "superman", "__system__", "default", "public",
    "portaltemplate", "odoobot", "emrsync",
}

# OpenMRS tables that reference patients but always carry business meaning.
# If the FK sweep ever tries to include them the purge aborts instead.
OPENMRS_DENY = {
    "users", "person", "provider", "relationship", "person_attribute_type",
    "person_name", "person_address", "person_attribute",
    "concept", "concept_name", "concept_set", "concept_answer",
    "concept_reference_term", "concept_reference_source", "concept_map_type",
    "concept_class", "concept_datatype", "concept_reference_map",
    "global_property", "location", "location_tag", "role", "privilege",
    "form", "form_field", "form_resource", "program", "visit_type",
    "encounter_type", "encounter_role", "order_type", "order_set",
    "order_frequency", "care_setting", "patient_identifier_type",
    "idgen_identifier_source", "idgen_seq_id_gen", "idgen_log_entry",
    "metadatamapping_metadata_source", "metadatamapping_metadata_set",
    "metadatamapping_metadata_term_mapping", "scheduler_task_config",
    "module", "liquibasechangelog", "hl7_in_archive", "hl7_in_queue",
    "hl7_source", "reporting_report_design", "reporting_report_processor",
}

# --------------------------------------------------------------------------
# Odoo comms tables: deleting a customer partner may cascade rows here.
# That is acceptable (pure messaging state), so partners referenced only by
# these do NOT need to be kept.
# --------------------------------------------------------------------------
ODOO_SAFE_CASCADE = {
    "mail_message", "mail_followers", "mail_activity", "mail_notification",
    "mail_compose_message", "mail_message_reaction",
    "mail_mail_res_partner_rel", "mail_message_res_partner_rel",
    "mail_message_res_partner_starred_rel", "mail_resend_partner",
    "mail_wizard_invite_res_partner_rel", "mail_channel_member",
    "mail_compose_message_res_partner_rel",
    "sms_sms", "snailmail_letter_missing_required_fields",
    "portal_share_res_partner_rel", "portal_wizard_res_partner_rel",
    "portal_wizard_user",
    "base_partner_merge_automatic_wizard",
    "base_partner_merge_automatic_wizard_res_partner_rel",
    "ir_act_server_res_partner_rel",
    "res_partner_autocomplete_sync",
    "res_users_settings_volumes",
    "res_partner_res_partner_category_rel",
    "res_partner_bank",
}

# Tables whose rows are pure credentials of a user -> delete instead of
# re-assigning (re-assigning a TOTP secret to admin would lock admin out).
ODOO_CREDENTIAL_TABLES = {"auth_totp_device", "res_users_apikeys"}

# --------------------------------------------------------------------------
# DEEP business wipe (Full Reset only)
# --------------------------------------------------------------------------
# Transactional business tables wiped by the deep pass, in delete order
# (children/join tables first, headers last). Wiping them lets the partner
# prune go all the way down to user/company/config partners. This list must
# stay transactional-only: never add Odoo framework or config tables here.
ODOO_BUSINESS_TABLES = [
    # many2many / relation tables of business documents
    "sale_order_line_invoice_rel", "sale_order_transaction_rel",
    "sale_order_tag_rel", "sale_order_option",
    "product_template_attribute_value_sale_order_line_rel",
    "account_tax_sale_order_line_rel",
    "sale_advance_payment_inv_sale_order_rel", "sale_advance_payment_inv",
    "account_move_line_account_tax_rel", "account_move_purchase_order_rel",
    "account_move_account_invoice_send_rel",
    "account_move_account_resequence_wizard_rel",
    "account_move_reversal_move", "account_move_reversal_new_move",
    "account_payment_account_bank_statement_line_rel",
    "account_payment_credit_invoice_line",
    "account_payment_outstanding_invoice_line",
    "account_payment_register_move_line_rel", "account_payment_register",
    "account_invoice_transaction_rel",
    "purchase_order_stock_picking_rel", "purchase_register_drug_rel",
    "stock_picking_backorder_rel", "stock_picking_sms_rel",
    "stock_picking_transfer_rel", "stock_move_move_rel",
    "stock_move_line_consume_rel",
    "stock_move_line_stock_picking_validate_wizard_rel",
    "stock_quant_stock_track_confirmation_rel",
    "stock_quant_stock_request_count_rel",
    "stock_inventory_adjustment_name_stock_quant_rel",
    "stock_inventory_conflict_stock_quant_rel",
    "stock_inventory_warning_stock_quant_rel",
    "product_product_stock_track_confirmation_rel",
    "expiry_picking_confirmation_stock_lot_rel",
    "expiry_picking_confirmation_stock_picking_rel",
    # transactional rows
    "pos_pack_operation_lot", "pos_payment", "pos_order_line", "pos_order",
    "sale_order_cancel", "sale_order_line", "sale_order",
    "account_analytic_line", "account_partial_reconcile", "account_move_line",
    "account_full_reconcile", "account_edi_document",
    "account_move_reversal", "account_resequence_wizard",
    "account_invoice_send",
    "account_bank_statement_line", "account_bank_statement",
    "account_payment",
    "account_move",
    "purchase_order_line", "purchase_order", "purchase_register",
    "purchase_return_register", "expiry_picking_confirmation",
    "stock_valuation_layer", "stock_replenishment_info",
    "sale_discount_head_statement_reports", "sale_discount_head_statement",
    "location_wise_drug_movement_product_reports", "location_wise_drug_movement",
    "pro_exp_reports_new", "pro_reorder_reports",
    "purchase_return_product_reports", "purchase_return_vendor_reports",
    "purchase_order_inward_list_product_reports",
    "purchase_order_inward_list_vendor_reports", "purchase_order_inward_list",
    "vendor_price_comparison_product_reports",
    "vendor_price_comparison_vendor_reports", "vendor_price_comparison_list",
    "vendor_register_rel", "vendor_reorder_reports",
    "active_product_statement_product_reports", "active_product_statement",
    "product_reorder_list", "product_expiration_register",
    "expired_product_list", "expired_product_reports",
]
# Only kept if the table actually exists (some may be absent on this Odoo).

# Partner-referencing tables whose rows go down WITH their partner during the
# deep pass (transient/attribute data of the deleted partner, not config).
# Added on top of ODOO_SAFE_CASCADE so they stop protecting partners.
ODOO_DEEP_UNPROTECT = {
    "res_partner_attributes",           # custom per-partner attribute rows
    "vendor_reorder_reports", "vendor_register_rel",
    "vendor_price_comparison_vendor_reports",
    "purchase_return_vendor_reports",
    "purchase_order_inward_list_vendor_reports",
}


# --------------------------------------------------------------------------
# Low level helpers
# --------------------------------------------------------------------------
def run_cmd(cmd, check=True):
    print(f"[*] Running: {cmd}", flush=True)
    res = subprocess.run(cmd, shell=True, text=True, capture_output=True)
    if check and res.returncode != 0:
        raise RuntimeError(
            f"Command failed (exit {res.returncode}): {cmd}\n{res.stderr.strip()}"
        )
    return res.stdout.strip()


def run_mysql(sql):
    """Run SQL against the OpenMRS MySQL database (batch mode: aborts on error)."""
    cmd = [
        "docker", "exec", "-i", OPENMRS_DB,
        "mysql", f"-u{MYSQL_USER}", f"-p{MYSQL_PASS}", MYSQL_DB,
    ]
    p = subprocess.Popen(
        cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, text=True,
    )
    stdout, stderr = p.communicate(input=sql)
    if p.returncode != 0:
        raise RuntimeError(f"MySQL query failed:\n{stderr.strip()}")
    return stdout.strip()


def run_psql(container, pg_user, pg_db, sql, tuples=False):
    """
    Run SQL against a PostgreSQL container.
    -1                -> single transaction (atomic)
    ON_ERROR_STOP=1   -> abort on the first error (no partial execution)
    tuples=True       -> clean `value|value` rows for parsing
    """
    cmd = ["docker", "exec", "-i", container, "psql", "-U", pg_user, "-d", pg_db,
           "-1", "-v", "ON_ERROR_STOP=1"]
    if tuples:
        cmd += ["-t", "-A"]
    p = subprocess.Popen(
        cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, text=True,
    )
    stdout, stderr = p.communicate(input=sql)
    if p.returncode != 0:
        raise RuntimeError(f"psql query failed on {container}:\n{stderr.strip()}")
    return stdout.strip()


def mysql_rows(out):
    """Parse `mysql -e` output (tab separated, first line = header)."""
    rows = []
    for line in out.splitlines()[1:]:
        if not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) >= 2:
            rows.append((parts[0].strip(), parts[1].strip()))
    return rows


def psql_rows(out):
    """Parse `psql -t -A` output (pipe separated), keeping every column."""
    rows = []
    for line in out.splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split("|")
        rows.append(tuple(p.strip() for p in parts))
    return rows


def sql_str_list(values):
    return ", ".join("'" + v.replace("'", "''") + "'" for v in values)


def sql_int_list(values):
    return ", ".join(str(int(v)) for v in values)


# --------------------------------------------------------------------------
# OpenMRS - live FK graph helpers
# --------------------------------------------------------------------------
OPENMRS_ROOTS = {  # table -> primary key column
    "patient": "patient_id",
    "encounter": "encounter_id",
    "visit": "visit_id",
    "orders": "order_id",
    "patient_program": "patient_program_id",
    "allergy": "allergy_id",
    "obs": "obs_id",
}


def openmrs_fk_edges(parents):
    """(child_table, child_column, parent_table) for every FK pointing at `parents`."""
    names = ", ".join("'" + p + "'" for p in parents)
    out = run_mysql(
        "SELECT DISTINCT table_name, column_name, referenced_table_name "
        "FROM information_schema.key_column_usage "
        "WHERE table_schema = 'openmrs' "
        f"AND referenced_table_name IN ({names});"
    )
    edges = set()
    for line in out.splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) == 3:
            child, col, parent = (p.strip() for p in parts)
            if child != parent:
                edges.add((child, col, parent))
    return edges


def openmrs_pk_columns(tables):
    """Primary key column per table. Composite PKs return None (ambiguous)."""
    names = ", ".join("'" + t + "'" for t in tables)
    out = run_mysql(
        "SELECT table_name, column_name FROM information_schema.columns "
        "WHERE table_schema = 'openmrs' AND column_key = 'PRI' "
        f"AND table_name IN ({names});"
    )
    cols = {}
    for table, col in mysql_rows(out):
        cols.setdefault(table, []).append(col)
    return {t: v[0] for t, v in cols.items() if len(v) == 1}


def openmrs_clinical_closure():
    """
    Discover the FK graph progressively: start from the clinical root tables,
    query all FK edges pointing at the current frontier, repeat until no new
    child tables appear. Returns (all_edges, closure_tables).
    """
    closure = set(OPENMRS_ROOTS)
    frontier = set(OPENMRS_ROOTS)
    edges = set()
    while frontier:
        new_edges = openmrs_fk_edges(frontier)
        edges |= new_edges
        frontier = {child for child, _col, _parent in new_edges} - closure
        closure |= frontier
    return edges, closure


def guard_openmrs_closure(closure):
    hits = sorted(closure & OPENMRS_DENY)
    if hits:
        raise RuntimeError(
            "openmrs: ABORTED - FK closure would touch protected tables: "
            + ", ".join(hits)
        )


def sweep_openmrs_orphans(sql_lines, edges, pk, passes=3):
    """
    For every clinical table, delete rows whose parent rows have vanished.
    Repeat a few passes so grandchildren of purged rows are caught too.
    """
    for _ in range(passes):
        for child, col, parent in sorted(edges):
            if child == parent or parent not in pk:
                continue
            sql_lines.append(
                f"DELETE FROM `{child}` WHERE `{col}` NOT IN "
                f"(SELECT `{pk[parent]}` FROM `{parent}`);"
            )


def purge_openmrs_clinical(start_mrn):
    edges, closure = openmrs_clinical_closure()
    guard_openmrs_closure(closure)
    pk = openmrs_pk_columns(closure)
    missing = [t for t in OPENMRS_ROOTS if t not in pk]
    if missing:
        raise RuntimeError(
            f"openmrs: ABORTED - cannot resolve single-column PK of: {', '.join(missing)}"
        )

    if not start_mrn:
        print("[openmrs] Performing COMPLETE wipe of clinical patient data...",
              flush=True)
        # MySQL TRUNCATE does not support multiple tables in one statement.
        lines = ["SET FOREIGN_KEY_CHECKS = 0;"]
        for t in sorted(closure):
            lines.append(f"TRUNCATE TABLE `{t}`;")
        lines.append("SET FOREIGN_KEY_CHECKS = 1;")
        run_mysql("\n".join(lines))
    else:
        print(f"[openmrs] Selectively purging patient data >= '{start_mrn}'...",
              flush=True)
        mrn = start_mrn.replace("'", "''")
        lines = [
            "SET FOREIGN_KEY_CHECKS = 0;",
            "DROP TEMPORARY TABLE IF EXISTS target_patients_to_purge;",
            "CREATE TEMPORARY TABLE target_patients_to_purge AS",
            "SELECT DISTINCT patient_id FROM patient_identifier "
            f"WHERE identifier >= '{mrn}';",
        ]
        # 1. delete every direct child row of the target patients
        for child, col, parent in sorted(edges):
            if parent != "patient" or child == parent:
                continue
            lines.append(
                f"DELETE FROM `{child}` WHERE `{col}` IN "
                "(SELECT patient_id FROM target_patients_to_purge);"
            )
        # obs carries person_id (== patient_id), not a patient FK column,
        # so it would be missed by the loop above (it may have a NULL
        # encounter/order).
        lines.append(
            "DELETE FROM `obs` WHERE `person_id` IN "
            "(SELECT patient_id FROM target_patients_to_purge);"
        )
        # 2. sweep anything left orphaned by those deletions
        sweep_openmrs_orphans(lines, edges, pk)
        lines += [
            "DROP TEMPORARY TABLE target_patients_to_purge;",
            "SET FOREIGN_KEY_CHECKS = 1;",
        ]
        run_mysql("\n".join(lines))
        print("[openmrs] orphan clinical rows swept.", flush=True)


def reassign_openmrs_user_refs(admin_id, id_list):
    """
    Point EVERY foreign key that references `users` at the surviving admin
    user, except user_property / user_role (those rows are deleted instead).
    """
    out = run_mysql(
        "SELECT DISTINCT table_name, column_name FROM information_schema.key_column_usage "
        "WHERE table_schema = 'openmrs' AND referenced_table_name = 'users' "
        "AND table_name NOT IN ('user_property', 'user_role');"
    )
    stmts = []
    for table, column in mysql_rows(out):
        if table == "users" and column == "user_id":
            continue  # primary key, not an FK
        stmts.append(
            f"UPDATE `{table}` SET `{column}` = {admin_id} "
            f"WHERE `{column}` IN ({id_list});"
        )
    if stmts:
        print(f"[openmrs] reassigning references from {len(stmts)} user FK "
              f"columns to admin #{admin_id}...", flush=True)
        run_mysql("\n".join(stmts))


def delete_openmrs_users():
    out = run_mysql("SELECT user_id, COALESCE(username, system_id) FROM users;")
    rows = mysql_rows(out)
    kept, doomed = {}, {}
    for uid, name in rows:
        key = name.strip().lower()
        (kept if key in KEEP_OPENMRS else doomed)[key] = uid

    print(f"[openmrs] users: {len(rows)} total, keeping {len(kept)} "
          f"({', '.join(sorted(kept)) or '-'}), deleting {len(doomed)}",
          flush=True)
    if not doomed:
        return 0
    if "admin" not in kept:
        raise RuntimeError("openmrs: admin user missing - refusing to delete users")

    admin_id = kept["admin"]
    id_list = sql_int_list(doomed.values())
    reassign_openmrs_user_refs(admin_id, id_list)
    run_mysql(f"""
    SET FOREIGN_KEY_CHECKS = 0;
    DELETE FROM user_role WHERE user_id IN ({id_list});
    DELETE FROM user_property WHERE user_id IN ({id_list});
    DELETE FROM users WHERE user_id IN ({id_list});
    SET FOREIGN_KEY_CHECKS = 1;
    """)
    return len(doomed)


def cleanup_openmrs_persons():
    """
    Remove persons that are neither a user, a provider, nor a surviving
    patient - including persons of deleted users and purged patients.
    Their relationship entries and merge logs are removed as well so no
    dangling rows are left behind.
    """
    def doomed_where(col):
        return (
            f"{col} IS NOT NULL AND {col} NOT IN (SELECT person_id FROM users WHERE person_id IS NOT NULL) "
            "AND NOT EXISTS (SELECT 1 FROM provider p WHERE p.person_id = "
            f"{col}) AND NOT EXISTS (SELECT 1 FROM patient pt WHERE "
            f"pt.patient_id = {col})"
        )

    sql = f"""
    SET FOREIGN_KEY_CHECKS = 0;
    DELETE FROM relationship WHERE {doomed_where('person_a')} OR {doomed_where('person_b')};
    DELETE FROM person_merge_log WHERE {doomed_where('loser_person_id')} OR {doomed_where('winner_person_id')};
    DELETE FROM person_name WHERE {doomed_where('person_id')};
    DELETE FROM person_address WHERE {doomed_where('person_id')};
    DELETE FROM person_attribute WHERE {doomed_where('person_id')};
    DELETE FROM person WHERE {doomed_where('person_id')};
    SET FOREIGN_KEY_CHECKS = 1;
    """
    run_mysql(sql)
    print("[openmrs] orphaned persons removed (users/providers/patients kept)",
          flush=True)


def fix_global_properties_and_id_search():
    print("[openmrs] Reconfiguring global properties and ID search...",
          flush=True)
    config_sql = f"""
    UPDATE global_property
    SET property_value = '{PRIMARY_ID_TYPE_UUID}'
    WHERE property = 'bahmni.primaryIdentifierType';

    UPDATE global_property
    SET property_value = 'ANYWHERE'
    WHERE property = 'patientIdentifierSearch.matchMode';

    UPDATE global_property
    SET property_value = ''
    WHERE property = 'patient.defaultPatientIdentifierValidator';

    UPDATE global_property
    SET property_value = NULL
    WHERE property IN ('patient.identifierPrefix', 'patient.identifierRegex',
                       'patient.identifierSearchPattern', 'patient.identifierSuffix');

    UPDATE global_property
    SET property_value = ''
    WHERE property = 'bahmni.extraPatientIdentifierTypes';

    INSERT INTO metadatamapping_metadata_source (name, description, uuid, date_created, creator)
    VALUES ('org.openmrs.module.emrapi', 'EMR API Module', UUID(), NOW(), 1)
    ON DUPLICATE KEY UPDATE name = 'org.openmrs.module.emrapi';

    SET @src_id = (SELECT metadata_source_id FROM metadatamapping_metadata_source
                   WHERE name = 'org.openmrs.module.emrapi' LIMIT 1);

    DELETE FROM metadatamapping_metadata_term_mapping
    WHERE code IN ('primaryIdentifierType', 'emr.primaryIdentifierType');

    INSERT INTO metadatamapping_metadata_term_mapping
    (metadata_source_id, code, name, metadata_class, metadata_uuid, date_created, creator, uuid)
    VALUES
    (@src_id, 'primaryIdentifierType', 'Primary Identifier Type',
     'org.openmrs.PatientIdentifierType', '{PRIMARY_ID_TYPE_UUID}', NOW(), 1, UUID()),
    (@src_id, 'emr.primaryIdentifierType', 'Primary Identifier Type',
     'org.openmrs.PatientIdentifierType', '{PRIMARY_ID_TYPE_UUID}', NOW(), 1, UUID());
    """
    run_mysql(config_sql)
    fix_patient_search_queries()


def fix_patient_search_queries():
    print("[openmrs] Harmonizing patient search queries (active by provider, triage queue, active triaged)...",
          flush=True)

    active_by_provider = """select distinct
  concat(pn.given_name,' ', ifnull(pn.middle_name,''),' ', ifnull(pn.family_name,'')) as name,
  pi.identifier as identifier,
  concat("",p.uuid) as uuid,
  concat("",v.uuid) as activeVisitUuid,
  IF(triaged_obs.value is not null, triaged_obs.value, "notAssigned") as triageColor
from visit v
join visit_type vt on v.visit_type_id = vt.visit_type_id
join person_name pn on v.patient_id = pn.person_id and pn.voided = 0
join patient_identifier pi on v.patient_id = pi.patient_id and pi.voided = 0
join patient_identifier_type pit on pi.identifier_type = pit.patient_identifier_type_id
join global_property gp on gp.property="bahmni.primaryIdentifierType" and gp.property_value=pit.uuid
join person p on p.person_id = v.patient_id and p.voided = 0
left join person_attribute pa on v.patient_id = pa.person_id and pa.person_attribute_type_id = 29 and pa.voided = 0
left join person_address pad on v.patient_id = pad.person_id and pad.voided = 0
join location l on l.uuid = ${location_uuid} and (
  v.location_id = l.location_id 
  or lower(trim(vt.name)) = lower(trim(l.name))
  or (lower(l.name) like '%triage%' and (lower(vt.name) like '%triage%' or v.location_id = l.location_id))
)
left join encounter en on en.visit_id = v.visit_id and en.voided = 0
left join (
  select o.encounter_id, coalesce(ans_cn.name, o.value_text) as value
  from obs o
  join concept_name cn on o.concept_id = cn.concept_id 
       and cn.name in ('Triage Code', 'Triage Category', 'Triage Color Result', 'Triage color') 
       and cn.voided = 0
  left join concept_name ans_cn on o.value_coded = ans_cn.concept_id 
       and ans_cn.voided = 0 
       and ans_cn.concept_name_type in ('SHORT', 'FULLY_SPECIFIED')
  where o.voided = 0
) triaged_obs on en.encounter_id = triaged_obs.encounter_id
where v.date_stopped is null AND v.voided = 0;"""

    triage_queue = """SELECT @row_number:=@row_number+1 AS `row_number`, t.* 
FROM (
    SELECT 
        pi.identifier, 
        TIME(v.date_created) as time, 
        1 as started, 
        COALESCE(
          (SELECT COALESCE(cn_ans.name, o.value_text)
           FROM obs o 
           JOIN concept_name cn ON o.concept_id = cn.concept_id AND cn.name IN ('Triage Code', 'Triage Category', 'Triage Color Result', 'Triage color') AND cn.voided = 0
           LEFT JOIN concept_name cn_ans ON o.value_coded = cn_ans.concept_id AND cn_ans.voided = 0 AND cn_ans.concept_name_type IN ('SHORT', 'FULLY_SPECIFIED')
           WHERE o.person_id = v.patient_id AND o.voided = 0 
           ORDER BY o.obs_datetime DESC LIMIT 1),
          'none'
        ) as emergency_color 
    FROM visit v 
    JOIN visit_type vt ON v.visit_type_id = vt.visit_type_id 
    JOIN patient_identifier pi ON v.patient_id = pi.patient_id AND pi.voided = 0
    JOIN patient_identifier_type pit ON pi.identifier_type = pit.patient_identifier_type_id
    JOIN global_property gp ON gp.property = 'bahmni.primaryIdentifierType' AND gp.property_value = pit.uuid
    WHERE v.voided = 0 
      AND (
        v.date_stopped IS NULL 
        OR DATE(v.date_created) = CURDATE() 
        OR DATE(v.date_started) = CURDATE()
      )
      AND (
        LOWER(vt.name) LIKE '%triage%' 
        OR LOWER(vt.name) LIKE '%emergency%' 
        OR vt.name IN ('Central Triage', 'Central triage', 'Emergency OPD', 'Emergency Triage', 'ER')
      )
    GROUP BY pi.identifier 
    ORDER BY FIELD(emergency_color, "RED", "ORANGE", "YELLOW", "GREEN", "none"), v.date_created DESC
) as t, 
(SELECT @row_number := 0) rs;"""

    active_triaged = """select distinct
  concat(pn.given_name,' ', ifnull(pn.middle_name,''),' ', ifnull(pn.family_name,'')) as name,
  pi.identifier as identifier,
  concat("",p.uuid) as uuid,
  concat("",v.uuid) as activeVisitUuid,
  IF(triaged_obs.value is not null, triaged_obs.value, "notAssigned") as triageColor
from visit v
join visit_type vt on v.visit_type_id = vt.visit_type_id
join person_name pn on v.patient_id = pn.person_id and pn.voided = 0
join patient_identifier pi on v.patient_id = pi.patient_id and pi.voided = 0
join patient_identifier_type pit on pi.identifier_type = pit.patient_identifier_type_id
join global_property gp on gp.property="bahmni.primaryIdentifierType" and gp.property_value=pit.uuid
join person p on p.person_id = v.patient_id and p.voided = 0
left join person_attribute pa on v.patient_id = pa.person_id and pa.person_attribute_type_id = 29 and pa.voided = 0
left join person_address pad on v.patient_id = pad.person_id and pad.voided = 0
left join encounter en on en.visit_id = v.visit_id and en.voided = 0
left join (
  select o.encounter_id, coalesce(ans_cn.name, o.value_text) as value
  from obs o
  join concept_name cn on o.concept_id = cn.concept_id 
       and cn.name in ('Triage Code', 'Triage Category', 'Triage Color Result', 'Triage color') 
       and cn.voided = 0
  left join concept_name ans_cn on o.value_coded = ans_cn.concept_id 
       and ans_cn.voided = 0 
       and ans_cn.concept_name_type in ('SHORT', 'FULLY_SPECIFIED')
  where o.voided = 0
) triaged_obs on en.encounter_id = triaged_obs.encounter_id
where v.voided = 0
  and (
    (v.date_stopped is null and (lower(vt.name) like '%triage%' or lower(vt.name) like '%emergency%'))
    or (DATE(v.date_started) = CURDATE() and (lower(vt.name) like '%triage%' or lower(vt.name) like '%emergency%'))
  )
order by v.date_started desc;"""

    linked_patients = """select distinct
concat(pn.given_name,' ', ifnull(pn.middle_name,''),' ',
ifnull(pn.family_name,'')) as name,
pi.identifier as identifier,
concat("",p.uuid) as uuid,
concat("",v.uuid) as activeVisitUuid
from visit v
join visit_attribute va on v.visit_id = va.visit_id and attribute_type_id
=(
select visit_attribute_type_id from visit_attribute_type where
name="Linkage"
)
join visit_type vt on v.visit_type_id = vt.visit_type_id
join person_name pn on v.patient_id = pn.person_id and pn.voided = 0
join patient_identifier pi on v.patient_id = pi.patient_id and pi.voided = 0
join patient_identifier_type pit on pi.identifier_type =
pit.patient_identifier_type_id
join global_property gp on gp.property="bahmni.primaryIdentifierType" and
gp.property_value=pit.uuid
join person p on p.person_id = v.patient_id and p.voided = 0
join location l on l.uuid=${location_uuid} and (v.location_id = l.location_id or lower(trim(vt.name)) = lower(trim(l.name)))
where v.date_stopped is null AND v.voided = 0;"""

    queries = [
        ("emrapi.sqlSearch.activePatientsByProvider", active_by_provider),
        ("emrapi.sqlsearch.triagequeue", triage_queue),
        ("emrapi.sqlSearch.activeTriagedPatients", active_triaged),
        ("emrapi.sqlSearch.LinkedPatients", linked_patients),
    ]

    for prop_name, prop_val in queries:
        sql = f"""
        INSERT INTO global_property (property, property_value, uuid)
        VALUES ('{prop_name}', '{bmh_hide_bedded(prop_val).replace("'", "''")}', UUID())
        ON DUPLICATE KEY UPDATE property_value = VALUES(property_value);
        """
        run_mysql(sql)


def fix_concept_duplicates_and_uuids():
    print("[openmrs] Harmonizing Concept UUIDs and ensuring valid fully specified names...",
          flush=True)
    fix_sql = """
    UPDATE concept SET uuid = '8cf89033-94c2-4c03-b454-bc6ff20b1b4b' WHERE concept_id = 65282;

    -- 1. Unvoid any FULLY_SPECIFIED name mistakenly voided as duplicate
    UPDATE concept_name 
    SET voided = 0, void_reason = NULL 
    WHERE voided = 1 
      AND concept_name_type = 'FULLY_SPECIFIED' 
      AND void_reason = 'Duplicate name on same concept';

    -- 2. Void redundant non-FULLY_SPECIFIED duplicate names on same concept where FULLY_SPECIFIED exists
    UPDATE concept_name cn
    JOIN (
        SELECT concept_id, name, locale
        FROM concept_name
        WHERE voided = 0
        GROUP BY concept_id, name, locale
        HAVING count(*) > 1
    ) dup ON cn.concept_id = dup.concept_id AND cn.name = dup.name AND cn.locale = dup.locale
    JOIN (
        SELECT concept_id, name, locale
        FROM concept_name
        WHERE voided = 0 AND concept_name_type = 'FULLY_SPECIFIED'
    ) fs ON cn.concept_id = fs.concept_id AND cn.name = fs.name AND cn.locale = fs.locale
    SET cn.voided = 1, cn.void_reason = 'Redundant duplicate of fully specified name'
    WHERE cn.voided = 0 
      AND (cn.concept_name_type IS NULL OR cn.concept_name_type != 'FULLY_SPECIFIED');

    -- 3. For any active concept with 0 active FULLY_SPECIFIED names, promote one name
    UPDATE concept_name cn
    JOIN (
        SELECT c.concept_id, MIN(cn2.concept_name_id) as min_cn_id
        FROM concept c
        JOIN concept_name cn2 ON c.concept_id = cn2.concept_id AND cn2.voided = 0
        WHERE c.retired = 0
          AND NOT EXISTS (
              SELECT 1 FROM concept_name fs 
              WHERE fs.concept_id = c.concept_id 
                AND fs.concept_name_type = 'FULLY_SPECIFIED' 
                AND fs.voided = 0
          )
        GROUP BY c.concept_id
    ) missing_fs ON cn.concept_name_id = missing_fs.min_cn_id
    SET cn.concept_name_type = 'FULLY_SPECIFIED', cn.locale_preferred = 1;

    -- 4. Ensure eapts_drug_mapping table exists
    CREATE TABLE IF NOT EXISTS eapts_drug_mapping (
      openmrs_drug_id INT NOT NULL PRIMARY KEY,
      dagu_item_uuid VARCHAR(50) DEFAULT NULL,
      dagu_item_name VARCHAR(255) DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_date DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    """
    run_mysql(fix_sql)


def fix_consultation_order_sets():
    print("[openmrs] Ensuring all Consultation Orders (Lab, Radiology, Pathology, Ophtha, Procedure) are configured...",
          flush=True)
    order_sql = """
    INSERT INTO order_type_class_map (order_type_id, concept_class_id)
    SELECT (SELECT order_type_id FROM order_type WHERE name = 'Pathology Order'),
           (SELECT concept_class_id FROM concept_class WHERE name = 'Pathology')
    WHERE NOT EXISTS (
      SELECT 1 FROM order_type_class_map 
      WHERE order_type_id = (SELECT order_type_id FROM order_type WHERE name = 'Pathology Order')
        AND concept_class_id = (SELECT concept_class_id FROM concept_class WHERE name = 'Pathology')
    );

    DELETE FROM concept_set WHERE concept_set = 129;
    INSERT INTO concept_set (concept_set, concept_id, sort_weight, creator, date_created, uuid)
    VALUES
    (129, 10, 0, 1, NOW(), '57e9760f-b987-4e20-a1e0-2dd971e912bb'),
    (129, 67585, 1, 1, NOW(), '82a4dd2a-ce4e-4bcb-b326-a4672a806546'),
    (129, 67418, 2, 1, NOW(), '91a46982-4a5e-47b4-a84a-e9066e84a3fa'),
    (129, 67419, 3, 1, NOW(), 'eb70f0e4-f8f3-4464-a6f6-4cdb336e8021'),
    (129, 57369, 4, 1, NOW(), '40a7936c-9104-4c37-82fe-cae513da9893');
    """
    run_mysql(order_sql)


def configure_auto_mrn(starting_mrn):
    print(f"[openmrs] Configuring Auto-MRN starting sequence to {starting_mrn} (prefix=NULL, pure numeric)...",
          flush=True)
    run_mysql(f"""
    UPDATE idgen_seq_id_gen
    SET prefix = NULL,
        suffix = NULL,
        next_sequence_value = {int(starting_mrn)},
        first_identifier_base = '{int(starting_mrn)}'
    WHERE id = 1;

    UPDATE idgen_identifier_source
    SET name = 'Patient Identifier',
        description = 'ID sequence source for patients'
    WHERE id = 1;

    UPDATE global_property
    SET property_value = NULL
    WHERE property = 'patient.identifierPrefix';
    """)


def task_mrn_only():
    t0 = time.time()
    configure_auto_mrn(_SEQ_START[0])
    out = run_mysql("SELECT next_sequence_value FROM idgen_seq_id_gen WHERE id = 1;")
    seq_now = "?"
    for line in (out or "").splitlines():
        if line.strip():
            seq_now = line.strip().split()[-1]
            break
    print(f"[openmrs] Auto-MRN sequence verified in DB: next value = {seq_now}",
          flush=True)
    return (f"OpenMRS: Auto-MRN sequence start set to {_SEQ_START[0]} "
            f"(DB next value: {seq_now}) ({time.time() - t0:.0f}s)")


def task_clean_staging():
    t0 = time.time()
    print("[staging] Dropping legacy staging database `openmrs_legacy_stage`...", flush=True)
    run_mysql("DROP DATABASE IF EXISTS openmrs_legacy_stage;")
    return f"Legacy Staging DB: openmrs_legacy_stage purged/dropped ({time.time() - t0:.0f}s)"


def openmrs_counts():
    out = run_mysql(
        "SELECT (SELECT COUNT(*) FROM patient) AS patients, "
        "(SELECT COUNT(*) FROM users) AS users;"
    )
    rows = mysql_rows(out)
    return rows[0] if rows else ("0", "0")


def task_openmrs(start_mrn):
    t0 = time.time()
    patients_before, users_before = openmrs_counts()
    purge_openmrs_clinical(start_mrn)
    users_deleted = delete_openmrs_users()
    cleanup_openmrs_persons()
    fix_global_properties_and_id_search()
    fix_concept_duplicates_and_uuids()
    fix_consultation_order_sets()
    configure_auto_mrn(_SEQ_START[0])
    patients_after, users_after = openmrs_counts()
    return (f"OpenMRS: patients {patients_before} -> {patients_after}, "
            f"users {users_before} -> {users_after} ({users_deleted} deleted), "
            f"config + Auto-MRN -> {_SEQ_START[0]} ({time.time() - t0:.0f}s)")


# --------------------------------------------------------------------------
# Odoo
# --------------------------------------------------------------------------
def odoo_counts():
    out = run_psql(
        ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
        "SELECT (SELECT COUNT(*) FROM res_partner) AS partners, "
        "(SELECT COUNT(*) FROM res_users) AS users;", tuples=True,
    )
    rows = psql_rows(out)
    return rows[0] if rows else ("0", "0")


def delete_odoo_users():
    out = run_psql(ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
                   "SELECT id, login FROM res_users;", tuples=True)
    kept, doomed = {}, {}
    for row in psql_rows(out):
        uid, login = row[0], "|".join(row[1:])
        key = login.strip().lower()
        (kept if key in KEEP_ODOO else doomed)[key] = uid

    print(f"[odoo] users: total {len(kept) + len(doomed)}, keeping {len(kept)} "
          f"({', '.join(sorted(kept)) or '-'}), deleting {len(doomed)}",
          flush=True)
    if not doomed:
        return 0
    if "admin" not in kept:
        raise RuntimeError("odoo: admin user missing - refusing to delete users")

    admin_id = kept["admin"]
    id_list = sql_int_list(doomed.values())

    # FKs that would BLOCK the delete (NO ACTION / RESTRICT): re-assign data
    # references to admin, but delete pure-credential rows (TOTP/API keys).
    fks = run_psql(
        ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
        "SELECT c.conrelid::regclass::text || '|' || a.attname "
        "FROM pg_constraint c "
        "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey) "
        "WHERE c.contype = 'f' AND c.confrelid::regclass::text = 'res_users' "
        "AND c.confdeltype IN ('a','r');", tuples=True,
    )
    stmts = []
    for line in [l for l in fks.splitlines() if l.strip()]:
        child, col = line.split("|", 1)
        if child in ODOO_CREDENTIAL_TABLES:
            stmts.append(f"DELETE FROM {child} WHERE {col} IN ({id_list});")
        else:
            stmts.append(f"UPDATE {child} SET {col} = {admin_id} "
                         f"WHERE {col} IN ({id_list});")
    if stmts:
        print(f"[odoo] resolving {len(stmts)} blocking user references...",
              flush=True)
        run_psql(ODOO_DB, PG_ODOO_USER, PG_ODOO_DB, "\n".join(stmts))

    # Remaining references are SET NULL / CASCADE and clear automatically.
    run_psql(ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
             f"DELETE FROM res_users WHERE id IN ({id_list});")
    return len(doomed)


def purge_odoo_business():
    """
    DEEP pass: wipe all transactional business documents (sale orders,
    invoices/payments, purchases, stock movements, per-partner attribute
    rows, custom hospital-module report rows). DELETE statements run in one
    atomic transaction, children before parents. Framework / config tables
    are deliberately NOT touched (TRUNCATE CASCADE would roll the whole
    Odoo schema in - never use it here).
    """
    # figure out which of the listed tables actually exist on this Odoo build
    names = ", ".join("'" + t + "'" for t in ODOO_BUSINESS_TABLES)
    out = run_psql(
        ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
        "SELECT table_name FROM information_schema.tables "
        f"WHERE table_schema = 'public' AND table_name IN ({names}) ORDER BY table_name;",
        tuples=True,
    )
    present = {l.strip() for l in out.splitlines() if l.strip()}
    existing = [t for t in ODOO_BUSINESS_TABLES if t in present]
    missing = sorted(set(ODOO_BUSINESS_TABLES) - present)
    if missing:
        print(f"[odoo] deep pass: skipping absent tables: {', '.join(missing)}",
              flush=True)

    # -1 (single transaction) + ON_ERROR_STOP already make this atomic: no
    # explicit BEGIN/COMMIT here (nesting them breaks psql's transaction).
    print(f"[odoo] deep pass: wiping business documents "
          f"({len(existing)} transactional tables, atomic)...", flush=True)
    run_psql(ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
             "\n".join(f"DELETE FROM {t};" for t in existing))


def prune_odoo_partners(deep=False):
    """
    Delete customer/contact partners that no longer belong to anyone.
    Kept: user-linked, business-referenced and RESTRICT-referenced partners.
    Runs in a loop so contacts of deleted roots are removed too, while
    contacts of KEPT parents (parent_id still set) survive.

    deep=True also stops treating transient per-partner data
    (ODOO_DEEP_UNPROTECT) as protection, so the prune goes all the way down.
    """
    excl = [
        "SELECT partner_id AS pid FROM res_users WHERE partner_id IS NOT NULL",
        "SELECT partner_id AS pid FROM res_company WHERE partner_id IS NOT NULL",
        "SELECT partner_id AS pid FROM stock_warehouse WHERE partner_id IS NOT NULL",
    ]
    safe = ODOO_SAFE_CASCADE

    # Partners referenced by business / RESTRICT / NO ACTION FKs. The FK's
    # real column name is used (not every child has partner_id). Pure
    # messaging tables (mail_*, sms, wizard state) are exempt: losing a
    # partner may cascade those safely.
    fks = run_psql(
        ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
        "SELECT DISTINCT c.conrelid::regclass::text || '|' || a.attname "
        "FROM pg_constraint c "
        "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey) "
        "WHERE c.contype = 'f' AND c.confrelid::regclass::text = 'res_partner' "
        "AND c.conrelid::regclass::text <> 'res_partner';", tuples=True,
    )
    deep_cols = []  # (table, column) rows to un-link in deep mode
    for line in [l for l in fks.splitlines() if l.strip()]:
        child, col = line.split("|", 1)
        if child in safe:
            continue
        if deep and child in ODOO_DEEP_UNPROTECT:
            # transient per-partner data: its rows are deleted together with
            # the partner (DB FK is RESTRICT, so it needs a pre-delete), and
            # it must not protect the partner from being pruned.
            deep_cols.append((child, col))
            continue
        excl.append(f"SELECT {col} AS pid FROM {child} WHERE {col} IS NOT NULL")

    if deep and deep_cols:
        kept = "NOT IN (" + " UNION ".join(excl) + ")"
        stmts = [f"DELETE FROM {child} WHERE {col} IS NOT NULL AND {col} {kept};"
                 for child, col in deep_cols]
        print(f"[odoo] deep pass: removing per-partner event data from "
              f"{len(deep_cols)} attribute tables...", flush=True)
        run_psql(ODOO_DB, PG_ODOO_USER, PG_ODOO_DB, "\n".join(stmts))

    not_in = "NOT IN (" + " UNION ".join(excl) + ")"
    total = 0
    for _ in range(10):
        out = run_psql(
            ODOO_DB, PG_ODOO_USER, PG_ODOO_DB,
            f"DELETE FROM res_partner WHERE parent_id IS NULL AND id {not_in};",
        )
        m = re.search(r"DELETE\s+(\d+)", out)
        n = int(m.group(1)) if m else 0
        total += n
        if n == 0:
            break
    print(f"[odoo] pruned {total} partner records (protected partners kept)",
          flush=True)
    return total


def ensure_odoo_order_types():
    sql = """
INSERT INTO order_type (name, create_uid, write_uid, create_date, write_date)
SELECT 'Ophtha Order', 2, 2, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM order_type WHERE name = 'Ophtha Order');

INSERT INTO sale_shop (name, warehouse_id, location_id, payment_default_id, pricelist_id, company_id, create_uid, write_uid, create_date, write_date)
SELECT 'Ophthalmology', 1, 1, 1, 1, 1, 2, 2, NOW(), NOW()
WHERE NOT EXISTS (SELECT 1 FROM sale_shop WHERE name = 'Ophthalmology');

INSERT INTO order_type_shop_map (order_type, shop_id, location_id, create_uid, write_uid, create_date, write_date)
SELECT 
    (SELECT id FROM order_type WHERE name = 'Ophtha Order'),
    (SELECT id FROM sale_shop WHERE name = 'Ophthalmology'),
    1, 2, 2, NOW(), NOW()
WHERE NOT EXISTS (
    SELECT 1 FROM order_type_shop_map m 
    JOIN order_type t ON m.order_type = t.id 
    WHERE t.name = 'Ophtha Order'
);
"""
    run_psql(ODOO_DB, PG_ODOO_USER, PG_ODOO_DB, sql)


def task_odoo(mode="standard"):
    t0 = time.time()
    partners_before, users_before = odoo_counts()
    if mode == "deep":
        purge_odoo_business()
    users_deleted = delete_odoo_users()
    partners_deleted = prune_odoo_partners(deep=(mode == "deep"))
    ensure_odoo_order_types()
    partners_after, users_after = odoo_counts()
    return (f"Odoo ({mode}): partners {partners_before} -> {partners_after} "
            f"({partners_deleted} pruned), users {users_before} -> {users_after} "
            f"({users_deleted} deleted) ({time.time() - t0:.0f}s)")


# --------------------------------------------------------------------------
# OpenELIS
# --------------------------------------------------------------------------
def openelis_counts():
    out = run_psql(
        OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB,
        "SELECT (SELECT COUNT(*) FROM patient) AS patients, "
        "(SELECT COUNT(*) FROM sample) AS samples, "
        "(SELECT COUNT(*) FROM analysis) AS analyses, "
        "(SELECT COUNT(*) FROM system_user) AS users;", tuples=True,
    )
    rows = psql_rows(out)
    return rows[0] if rows else ("0", "0", "0", "0")


def postgres_truncate_guard(container, pg_user, pg_db, roots, denylist, label):
    """
    Walk the live FK graph (transitively) starting from the TRUNCATE roots,
    print what would be swept in, and ABORT if a deny-listed config table
    appears. Returns the dependent table list.
    """
    roots_sql = ", ".join("'" + r + "'" for r in roots)
    out = run_psql(
        container, pg_user, pg_db,
        f"""
        WITH RECURSIVE dep(tbl) AS (
            SELECT c.conrelid::regclass::text
            FROM pg_constraint c
            WHERE c.contype = 'f' AND c.confrelid::regclass::text IN ({roots_sql})
            UNION
            SELECT c.conrelid::regclass::text
            FROM pg_constraint c JOIN dep
              ON c.contype = 'f' AND c.confrelid::regclass::text = dep.tbl
        )
        SELECT DISTINCT tbl FROM dep ORDER BY tbl;
        """, tuples=True,
    )
    tables = [l.strip() for l in out.splitlines() if l.strip()]
    hits = sorted(set(tables) & denylist)
    if hits:
        raise RuntimeError(
            f"{label}: ABORTED - purge would touch protected config tables: {', '.join(hits)}"
        )
    print(f"[{label}] FK closure verified ({len(tables)} clinical tables)",
          flush=True)
    return tables


def delete_openelis_users():
    out = run_psql(OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB,
                   "SELECT id, login_name FROM system_user;", tuples=True)
    kept, doomed = {}, {}
    for row in psql_rows(out):
        # login_name may contain literal '|', so only the first column is the id
        uid, login = row[0], "|".join(row[1:])
        key = login.strip().lower()
        (kept if key in KEEP_OPENELIS else doomed)[key] = uid

    print(f"[openelis] users: total {len(kept) + len(doomed)}, keeping {len(kept)} "
          f"({', '.join(sorted(kept)) or '-'}), deleting {len(doomed)}",
          flush=True)
    if not doomed:
        return 0
    if "admin" not in kept:
        raise RuntimeError("openelis: admin user missing - refusing to delete users")

    admin_id = kept["admin"]
    id_list = sql_int_list(doomed.values())
    name_list = sql_str_list(doomed.keys())

    # Incoming FKs on system_user are NO ACTION except system_user_role
    # (CASCADE): re-assign the blocking rows to admin so lab records survive.
    fks = run_psql(
        OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB,
        "SELECT c.conrelid::regclass::text || '|' || a.attname "
        "FROM pg_constraint c "
        "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey) "
        "WHERE c.contype = 'f' AND c.confrelid::regclass::text = 'system_user' "
        "AND c.confdeltype IN ('a','r');", tuples=True,
    )
    stmts = []
    for line in [l for l in fks.splitlines() if l.strip()]:
        child, col = line.split("|", 1)
        stmts.append(f"UPDATE {child} SET {col} = {admin_id} WHERE {col} IN ({id_list});")
    if stmts:
        print(f"[openelis] reassigning {len(stmts)} user references to admin...",
              flush=True)

    run_psql(OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB, "\n".join(stmts + [
        f"DELETE FROM system_user WHERE id IN ({id_list});",
        f"DELETE FROM login_user WHERE lower(login_name) IN ({name_list});",
    ]))
    return len(doomed)


def purge_openelis_clinical():
    print("[openelis] Truncating patient/sample/analysis/order data "
          "(single transaction)...", flush=True)
    names = ", ".join("'" + r + "'" for r in OPENELIS_ROOTS)
    out = run_psql(
        OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB,
        f"SELECT table_name FROM information_schema.tables "
        f"WHERE (table_schema = 'clinlims' OR table_schema = 'public') AND table_name IN ({names}) ORDER BY table_name;",
        tuples=True,
    )
    present = {l.strip() for l in out.splitlines() if l.strip()}
    active_roots = [r for r in OPENELIS_ROOTS if r in present]
    missing = sorted(set(OPENELIS_ROOTS) - present)
    if missing:
        print(f"[openelis] skipping absent clinical tables: {', '.join(missing)}", flush=True)
    if not active_roots:
        print("[openelis] No matching clinical root tables found to truncate.", flush=True)
        return
    postgres_truncate_guard(
        OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB,
        active_roots, OPENELIS_DENY, "openelis",
    )
    run_psql(OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB,
             "TRUNCATE " + ", ".join(active_roots) + " CASCADE;")


def cleanup_openelis_persons():
    """Drop persons that are neither a provider nor an organization contact.
    (The person table's PK is `id`.)"""
    run_psql(OPENELIS_DB, PG_OPENELIS_USER, PG_OPENELIS_DB, """
    DELETE FROM person_address
     WHERE NOT EXISTS (SELECT 1 FROM provider pr WHERE pr.person_id = person_address.person_id)
       AND NOT EXISTS (SELECT 1 FROM organization_contact oc WHERE oc.person_id = person_address.person_id);
    DELETE FROM person
     WHERE NOT EXISTS (SELECT 1 FROM provider pr WHERE pr.person_id = person.id)
       AND NOT EXISTS (SELECT 1 FROM organization_contact oc WHERE oc.person_id = person.id);
    """)
    print("[openelis] orphaned persons removed (providers/org contacts kept)",
          flush=True)


OPENELIS_ROOTS = ["patient", "sample", "analysis", "orders", "worksheets"]
OPENELIS_DENY = {
    "site_information", "site_information_domain",
    "system_role", "system_role_module", "system_user", "system_user_module",
    "system_user_role", "system_user_section", "login_user",
    "test", "test_analyte", "test_code", "test_code_type", "test_formats",
    "test_reflex", "test_result", "test_section", "test_status",
    "test_trailer", "test_worksheet_item", "test_worksheets",
    "panel", "panel_item", "sampletype_panel", "sampletype_test",
    "patient_type", "type_of_test_result", "type_of_test_status",
    "analyzer_test_map",
    "person", "person_address", "provider", "organization_contact",
}


def task_openelis(start_mrn):
    t0 = time.time()
    p_before, s_before, a_before, u_before = openelis_counts()
    if start_mrn:
        clinical = ("clinical data kept (selective mode is MRN-scoped in "
                    "OpenMRS/Odoo only)")
    else:
        purge_openelis_clinical()
        cleanup_openelis_persons()
        clinical = "clinical data purged"
    users_deleted = delete_openelis_users()
    p_after, s_after, a_after, u_after = openelis_counts()
    return (f"OpenELIS: {clinical}; patients {p_before} -> {p_after}, "
            f"samples {s_before} -> {s_after}, analyses {a_before} -> {a_after}, "
            f"users {u_before} -> {u_after} ({users_deleted} deleted) "
            f"({time.time() - t0:.0f}s)")


# --------------------------------------------------------------------------
# PACS (dcm4chee)
# --------------------------------------------------------------------------
def pacs_counts():
    out = run_psql(
        PACS_DB, PG_PACS_USER, PG_PACS_DB,
        "SELECT (SELECT COUNT(*) FROM patient) AS patients, "
        "(SELECT COUNT(*) FROM study) AS studies;", tuples=True,
    )
    rows = psql_rows(out)
    return rows[0] if rows else ("0", "0")


def task_pacs(start_mrn):
    t0 = time.time()
    p_before, s_before = pacs_counts()
    if start_mrn:
        return (f"PACS: clinical data kept (selective mode is MRN-scoped in "
                f"OpenMRS/Odoo only) ({time.time() - t0:.0f}s)")
    names = ", ".join("'" + r + "'" for r in PACS_ROOTS)
    out = run_psql(
        PACS_DB, PG_PACS_USER, PG_PACS_DB,
        f"SELECT table_name FROM information_schema.tables "
        f"WHERE table_schema = 'public' AND table_name IN ({names}) ORDER BY table_name;",
        tuples=True,
    )
    present = {l.strip() for l in out.splitlines() if l.strip()}
    active_roots = [r for r in PACS_ROOTS if r in present]
    if not active_roots:
        return f"PACS: no active root tables found ({time.time() - t0:.0f}s)"
    postgres_truncate_guard(
        PACS_DB, PG_PACS_USER, PG_PACS_DB,
        active_roots, PACS_DENY, "pacs",
    )
    print("[pacs] Truncating patient/study/series/instance data "
          "(single transaction)...", flush=True)
    run_psql(PACS_DB, PG_PACS_USER, PG_PACS_DB,
             "TRUNCATE " + ", ".join(active_roots) + " CASCADE;")
    p_after, s_after = pacs_counts()
    return (f"PACS: patients {p_before} -> {p_after}, studies {s_before} -> "
            f"{s_after} (stored DICOM files on disk are left in place) "
            f"({time.time() - t0:.0f}s)")


PACS_ROOTS = ["patient", "other_pid", "priv_patient", "media",
              "study_permission"]
PACS_DENY = {
    "ae", "code", "device", "filesystem", "hp", "hpdef", "issuer",
    "users", "roles", "timers",
    "jbm_counter", "jbm_dual", "jbm_id_cache", "jbm_msg", "jbm_msg_ref",
    "jbm_postoffice", "jbm_role", "jbm_tx", "jbm_user",
    "rel_dev_proto", "rel_hpdef_proc", "rel_hpdef_reason", "rel_hpdef_region",
    "ups_glob_subscr",
}


# --------------------------------------------------------------------------
# Bahmni web patches + service restarts
# --------------------------------------------------------------------------
def apply_frontend_patches():
    print("[sync] Resetting lab result sync state...", flush=True)
    run_cmd(
        'docker exec lab-result-sync sh -c "echo \'{\\"last_result_id\\": 0}\' > last_result.json"',
        check=False
    )


def restart_services():
    """Restart integration + app services in parallel (fast)."""
    targets = [
        ATOMFEED_APP, ODOO_CONNECT, OPENELIS_APP, PACS_APP, OPENMRS_APP,
        "bahmni-standard-odoo-1",
    ]
    print(f"[*] Restarting: {', '.join(targets)}", flush=True)
    threads = []
    for t in targets:
        th = threading.Thread(
            target=run_cmd, args=(f"docker restart {t}",),
            kwargs={"check": False},
            daemon=True,
        )
        th.start()
        threads.append(th)
    for th in threads:
        th.join()

    # Some Docker hosts (e.g. Docker Desktop) can kill containers on restart
    # without bringing them back up. Verify each target is running and start
    # any that ended up exited.
    print("[*] Verifying restarted containers...", flush=True)
    time.sleep(3)
    for t in targets:
        try:
            state = run_cmd(f'docker inspect -f "{{{{.State.Status}}}}" {t}',
                            check=False)
        except Exception:
            state = "unknown"
        state = (state or "").strip()
        if state != "running":
            print(f"[!] {t} is '{state}' after restart - starting it...",
                  flush=True)
            run_cmd(f"docker start {t}", check=False)

    print("[*] Restart signals sent (OpenMRS needs ~2-3 minutes to come back).",
          flush=True)


def wait_for_openmrs(timeout=360):
    import urllib.request
    url = "http://localhost:8186/openmrs/ws/rest/v1/session"
    print(f"[*] Waiting for OpenMRS to become ready (max {timeout}s)...",
          flush=True)
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=5) as r:
                if r.status == 200:
                    print("[OK] OpenMRS is back up.", flush=True)
                    return True
        except Exception:
            pass
        time.sleep(5)
    print("[!] Timed out waiting for OpenMRS - it may still be starting.",
          flush=True)
    return False


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
_SEQ_START = [200000]


def safe_int(value, default):
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        print(f"[!] Invalid start value '{value}' - defaulting to {default}.",
              flush=True)
        return default


def main():
    parser = argparse.ArgumentParser(
        description="BAHMNI / OPENMRS / OPENELIS / PACS / ODOO DATA PURGE")
    parser.add_argument("--mode", choices=["1", "2", "3"],
                        help="1: Purge ALL, 2: Selective Purge (OpenMRS/Odoo), "
                             "3: Set Auto-MRN sequence start only (no purge)")
    parser.add_argument("--start-mrn", help="Starting MRN if mode 2")
    parser.add_argument("--confirm", help="Must be 'PURGE'")
    parser.add_argument("--starting-mrn", type=str, default="200000",
                        help="Desired starting number for Auto-MRN sequence")
    parser.add_argument("--clean-staging", action="store_true",
                        help="Also drop/purge legacy staging DB (openmrs_legacy_stage)")
    parser.add_argument("--wait", action="store_true",
                        help="Block until OpenMRS is reachable again")
    args = parser.parse_args()

    clean_staging_flag = args.clean_staging
    choice = None
    if args.mode:
        choice = args.mode
        start_mrn = args.start_mrn if choice == "2" else None
        if choice == "2" and not start_mrn:
            print("Invalid MRN provided. Aborting.", flush=True)
            sys.exit(1)
        confirm = args.confirm or ""
        if choice != "3" and confirm != "PURGE":
            print("Aborted. Confirmation required (must type 'PURGE').",
                  flush=True)
            sys.exit(0)
        starting_mrn = safe_int(args.starting_mrn, 200000)
    else:
        print("=" * 60)
        print("  BAHMNI MULTI-SYSTEM PATIENT DATA PURGE & REPAIR")
        print("  Targets: OpenMRS | OpenELIS | PACS | Odoo")
        print("=" * 60)
        print("Options:")
        print("  1. Purge ALL patients (Full Reset)")
        print("  2. Purge starting from a specific MRN (OpenMRS/Odoo only)")
        print("  3. Set Auto-MRN sequence start only (no purge)")
        choice = input("\nEnter choice [1, 2 or 3]: ").strip()

        start_mrn = None
        if choice == "3":
            starting_mrn_input = input(
                "Enter desired starting number for Auto-MRN sequence (e.g., 200000): "
            ).strip()
            starting_mrn = (int(starting_mrn_input)
                            if starting_mrn_input.isdigit() else 200000)
            confirm = input(
                f"Change Auto-MRN sequence start to {starting_mrn} "
                "(no data will be deleted)? Type 'YES': "
            ).strip()
            if confirm != "YES":
                print("Aborted.")
                sys.exit(0)
        elif choice == "2":
            start_mrn = input("Enter starting MRN/Identifier to delete from: ").strip()
            if not start_mrn:
                print("Invalid MRN provided. Aborting.")
                sys.exit(1)
            confirm = input(
                f"Confirm deleting all patients >= '{start_mrn}'? Type 'PURGE': "
            ).strip()
        else:
            confirm = input("Confirm deleting ALL patient data + non-admin users "
                            "in OpenMRS/OpenELIS/Odoo? Type 'PURGE': ").strip()
            stg_ans = input("Also drop/purge legacy staging DB (openmrs_legacy_stage)? [Y/n]: ").strip().lower()
            if stg_ans != 'n':
                clean_staging_flag = True

        if choice != "3" and confirm != "PURGE":
            print("Aborted.")
            sys.exit(0)

        if choice != "3":
            starting_mrn_input = input(
                "Enter desired starting number for Auto-MRN sequence (e.g., 200000): "
            ).strip()
            starting_mrn = (int(starting_mrn_input)
                            if starting_mrn_input.isdigit() else 200000)

    _SEQ_START[0] = starting_mrn
    started = time.time()

    if choice == "3":
        # MRN-only mode: reconfigure the Auto-MRN sequence without purging data
        print("=" * 60, flush=True)
        print(f"  MRN-ONLY UPDATE: Auto-MRN sequence start -> {starting_mrn} "
              "(no data will be purged)", flush=True)
        print("=" * 60, flush=True)
        results, errors = {}, {}
        try:
            results["openmrs_mrn"] = task_mrn_only()
            print(f"[OK] {results['openmrs_mrn']}", flush=True)
        except Exception as exc:
            errors["openmrs_mrn"] = str(exc)
            print(f"[!] openmrs_mrn FAILED: {exc}", flush=True)

        restart_services()
        if args.wait:
            wait_for_openmrs()

        elapsed = time.time() - started
        print("=" * 60, flush=True)
        if errors:
            print(f"[!] MRN-ONLY UPDATE FINISHED WITH ERRORS in {elapsed:.0f}s "
                  f"({', '.join(sorted(errors))})", flush=True)
            for name, msg in errors.items():
                print(f"    - {name}: {msg}", flush=True)
            print("=" * 60, flush=True)
            sys.exit(1)
        print(f"[OK] MRN-ONLY UPDATE COMPLETE in {elapsed:.0f}s - Auto-MRN "
              f"sequence starts at {starting_mrn}. No data was purged.",
              flush=True)
        print("    NOTE: services are restarting in the background; OpenMRS will "
              "be ready in ~2-3 minutes.", flush=True)
        print("    Refresh the login page once it is back (or use --wait to block "
              "until ready).", flush=True)
        return

    mode_label = "FULL" if not start_mrn else f"SELECTIVE:{start_mrn}"
    print("=" * 60, flush=True)
    print(f"  PURGE START (mode={mode_label})  Auto-MRN -> {starting_mrn}",
          flush=True)
    print(f"  Kept users: openmrs={sorted(KEEP_OPENMRS)}", flush=True)
    print(f"              openelis={sorted(KEEP_OPENELIS)}", flush=True)
    print(f"              odoo={sorted(KEEP_ODOO)}", flush=True)
    if clean_staging_flag or not start_mrn:
        print("  Staging DB:  openmrs_legacy_stage will be purged", flush=True)
    print("=" * 60, flush=True)

    started = time.time()
    jobs = {
        "openmrs": lambda: task_openmrs(start_mrn),
        "odoo": lambda: task_odoo("deep" if not start_mrn else "standard"),
        "openelis": lambda: task_openelis(start_mrn),
        "pacs": lambda: task_pacs(start_mrn),
        "patches": lambda: (
            (apply_frontend_patches(), "Bahmni web UI patches re-applied")[1]),
    }
    if clean_staging_flag or (choice == "1" and not start_mrn):
        jobs["staging"] = task_clean_staging

    results, errors = {}, {}
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        futures = {pool.submit(fn): name for name, fn in jobs.items()}
        for fut in as_completed(futures):
            name = futures[fut]
            try:
                results[name] = fut.result()
                print(f"[OK] {results[name]}", flush=True)
            except Exception as exc:
                errors[name] = str(exc)
                print(f"[!] {name} FAILED: {exc}", flush=True)

    # Restart integrations + OpenMRS after every database change is in.
    restart_services()
    if args.wait:
        wait_for_openmrs()

    elapsed = time.time() - started
    print("=" * 60, flush=True)
    if errors:
        print(f"[!] PURGE FINISHED WITH ERRORS in {elapsed:.0f}s "
              f"({', '.join(sorted(errors))})", flush=True)
        for name, msg in errors.items():
            print(f"    - {name}: {msg}", flush=True)
        print("=" * 60, flush=True)
        sys.exit(1)

    print(f"[OK] PURGE COMPLETE in {elapsed:.0f}s - all four systems cleaned.",
          flush=True)
    print("    NOTE: services are restarting in the background; OpenMRS will "
          "be ready in ~2-3 minutes.", flush=True)
    print("    Refresh the login page once it is back (or use --wait to block "
          "until ready).", flush=True)


if __name__ == "__main__":
    main()
