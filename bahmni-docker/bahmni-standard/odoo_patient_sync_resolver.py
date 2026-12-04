#!/usr/bin/env python3
"""Odoo Duplicate Patient MRN & Missing Order Sync Resolver."""

import json
import re
import subprocess
import urllib.request


ODOODB_CONTAINER = "bahmni-standard-odoodb-1"
OPENMRSDB_CONTAINER = "bahmni-standard-openmrsdb-1"
MYSQL_PASS = "adminAdmin!123"


def _sql_escape(val):
    return str(val).replace("'", "''")


def _run_odoo_psql(sql_query, sep="\t"):
    cmd = [
        "docker", "exec", "-i", ODOODB_CONTAINER,
        "psql", "-U", "odoo", "-d", "odoo", "-t", "-A", "-F", sep, "-c", sql_query
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Odoo DB error: {err}")
    out = res.stdout.decode("utf-8", errors="replace")
    return [line.split(sep) for line in out.strip().split("\n") if line.strip()]


def _run_odoo_exec(sql_query):
    cmd = [
        "docker", "exec", "-i", ODOODB_CONTAINER,
        "psql", "-U", "odoo", "-d", "odoo", "-v", "ON_ERROR_STOP=1", "-c", sql_query
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"Odoo DB exec error: {err}")
    return res.stdout.decode("utf-8", errors="replace")


def _run_openmrs_mysql(sql_query):
    cmd = [
        "docker", "exec", "-i", "-e", f"MYSQL_PWD={MYSQL_PASS}", OPENMRSDB_CONTAINER,
        "mysql", "-u", "root", "-N", "-B", "openmrs", "-e", sql_query
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        err = res.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"OpenMRS DB error: {err}")
    out = res.stdout.decode("utf-8", errors="replace")
    return [line.split("\t") for line in out.strip().split("\n") if line.strip()]


def _validate_identifier(identifier):
    ident = str(identifier or "").strip()
    if not ident or not re.match(r"^[a-zA-Z0-9._-]+$", ident):
        raise ValueError("Invalid Patient MRN / Identifier.")
    return ident


def diagnose_patient(identifier):
    ident = _validate_identifier(identifier)
    esc = _sql_escape(ident)
    stripped = ident.lstrip("0") or "0"
    esc_stripped = _sql_escape(stripped)

    # 1. OpenMRS lookup
    pt_rows = _run_openmrs_mysql(f"""
        SELECT p.patient_id, per.uuid, pi.identifier,
               TRIM(CONCAT(COALESCE(pn.given_name, ''), ' ', COALESCE(pn.middle_name, ''), ' ', COALESCE(pn.family_name, '')))
        FROM patient p
        JOIN person per ON p.patient_id = per.person_id
        JOIN patient_identifier pi ON p.patient_id = pi.patient_id AND pi.voided = 0
        LEFT JOIN person_name pn ON p.patient_id = pn.person_id AND pn.voided = 0 AND pn.preferred = 1
        WHERE pi.identifier = '{esc}'
           OR (pi.identifier REGEXP '^[0-9]+$' AND TRIM(LEADING '0' FROM pi.identifier) = '{esc_stripped}')
        ORDER BY (pi.identifier = '{esc}') DESC, pi.preferred DESC, pi.patient_identifier_id DESC
        LIMIT 1;
    """)

    patient = None
    openmrs_orders = []
    if pt_rows:
        r = pt_rows[0]
        patient = {
            "patient_id": int(r[0]),
            "uuid": r[1],
            "identifier": r[2],
            "name": re.sub(r"\s+", " ", r[3]).strip() if len(r) > 3 else r[2],
        }
        ord_rows = _run_openmrs_mysql(f"""
            SELECT o.uuid, o.order_number, ot.name, COALESCE(cn.name, ''), DATE_FORMAT(o.date_created, '%Y-%m-%d %H:%i:%s'), e.uuid
            FROM orders o
            JOIN order_type ot ON o.order_type_id = ot.order_type_id
            JOIN users u ON o.creator = u.user_id
            LEFT JOIN concept_name cn ON o.concept_id = cn.concept_id AND cn.locale = 'en' AND cn.concept_name_type = 'FULLY_SPECIFIED' AND cn.voided = 0
            JOIN encounter e ON o.encounter_id = e.encounter_id
            WHERE o.patient_id = {patient['patient_id']}
              AND o.voided = 0
              AND o.order_action != 'DISCONTINUE'
              AND u.username != 'Lab System'
              AND ot.name IN ('Lab Order', 'Radiology Order', 'Drug Order')
            ORDER BY o.date_created DESC
            LIMIT 15;
        """)
        for orow in ord_rows:
            openmrs_orders.append({
                "order_uuid": orow[0],
                "order_number": orow[1],
                "order_type": orow[2],
                "concept_name": orow[3],
                "date_created": orow[4],
                "encounter_uuid": orow[5],
                "in_odoo": False,
            })

    # 2. Odoo res_partner lookup
    where_parts = [
        f"rp.ref = '{esc}'",
        f"(rp.ref ~ '^[0-9]+$' AND LTRIM(rp.ref, '0') = '{esc_stripped}')"
    ]
    if patient and patient.get("uuid"):
        where_parts.append(f"rp.uuid = '{_sql_escape(patient['uuid'])}'")

    partner_rows = _run_odoo_psql(f"""
        SELECT rp.id, COALESCE(rp.name, ''), COALESCE(rp.ref, ''), COALESCE(rp.uuid, ''),
               TO_CHAR(rp.create_date, 'YYYY-MM-DD HH24:MI:SS'),
               (SELECT COUNT(*) FROM sale_order so WHERE so.partner_id = rp.id),
               (SELECT COUNT(*) FROM account_move am WHERE am.partner_id = rp.id)
        FROM res_partner rp
        WHERE rp.active = true AND ({' OR '.join(where_parts)})
        ORDER BY rp.id ASC;
    """)

    partners = []
    partner_ids = []
    for pr in partner_rows:
        pid = int(pr[0])
        partner_ids.append(str(pid))
        partners.append({
            "id": pid,
            "name": pr[1],
            "ref": pr[2],
            "uuid": pr[3],
            "create_date": pr[4],
            "sale_order_count": int(pr[5]),
            "account_move_count": int(pr[6]),
        })

    # 3. Odoo sale_orders across all matching partners
    odoo_orders = []
    if partner_ids:
        so_rows = _run_odoo_psql(f"""
            SELECT so.id, so.name, so.partner_id, COALESCE(rp.ref, ''), so.state, so.amount_total,
                   TO_CHAR(so.create_date, 'YYYY-MM-DD HH24:MI:SS'),
                   (SELECT COUNT(*) FROM sale_order_line sol WHERE sol.order_id = so.id)
            FROM sale_order so
            JOIN res_partner rp ON so.partner_id = rp.id
            WHERE so.partner_id IN ({','.join(partner_ids)})
            ORDER BY so.id DESC
            LIMIT 15;
        """)
        for sr in so_rows:
            odoo_orders.append({
                "id": int(sr[0]),
                "name": sr[1],
                "partner_id": int(sr[2]),
                "partner_ref": sr[3],
                "state": sr[4],
                "amount_total": float(sr[5]),
                "create_date": sr[6],
                "line_count": int(sr[7]),
            })

    # 4. Cross-check OpenMRS orders in Odoo sale_order_line
    if openmrs_orders:
        uuids_sql = ",".join(f"'{_sql_escape(o['order_uuid'])}'" for o in openmrs_orders)
        found_rows = _run_odoo_psql(f"""
            SELECT DISTINCT sol.external_order_id
            FROM sale_order_line sol
            WHERE sol.external_order_id IN ({uuids_sql});
        """)
        found_set = {r[0] for r in found_rows}
        for o in openmrs_orders:
            if o["order_uuid"] in found_set:
                o["in_odoo"] = True

    missing_orders = [o for o in openmrs_orders if not o["in_odoo"]]
    dup_partners = len(partners) > 1
    ref_mismatch = bool(patient and any(p["ref"] != patient["identifier"] for p in partners))
    has_issues = dup_partners or ref_mismatch or (len(missing_orders) > 0) or (patient is not None and len(partners) == 0)

    reasons = []
    if dup_partners:
        refs_str = ", ".join(f"#{p['id']} (ref={p['ref'] or 'NULL'})" for p in partners)
        reasons.append(f"Found {len(partners)} duplicate Odoo partner records: {refs_str}")
    if ref_mismatch:
        reasons.append(f"Odoo partner MRN does not match OpenMRS preferred MRN '{patient['identifier']}'")
    if patient and len(partners) == 0:
        reasons.append(f"Patient '{patient['identifier']}' exists in OpenMRS but has no partner record in Odoo")
    if missing_orders:
        reasons.append(f"{len(missing_orders)} recent OpenMRS order(s) not found in Odoo sale order lines")

    return {
        "success": True,
        "query": ident,
        "patient": patient,
        "partners": partners,
        "odoo_orders": odoo_orders,
        "openmrs_orders": openmrs_orders,
        "issues": {
            "duplicate_partners": dup_partners,
            "ref_mismatch": ref_mismatch,
            "missing_partner": bool(patient and len(partners) == 0),
            "missing_orders_count": len(missing_orders),
            "has_issues": has_issues,
            "summary": " | ".join(reasons) if reasons else "No sync issues detected. Patient MRN and orders are aligned in Odoo."
        }
    }


def _merge_partner_group(partner_dicts, canonical_ref=None, canonical_uuid=None):
    """Merge multiple res_partner records into one surviving partner inside a transaction."""
    if not partner_dicts:
        return None
    # Keep partner with most orders/invoices, tie-break lowest ID
    sorted_p = sorted(
        partner_dicts,
        key=lambda p: (-(p["sale_order_count"] + p["account_move_count"]), p["id"])
    )
    keep = sorted_p[0]
    dups = sorted_p[1:]

    sql_stmts = ["BEGIN;"]
    moved_orders = 0
    for d in dups:
        did = d["id"]
        kid = keep["id"]
        moved_orders += d["sale_order_count"]
        sql_stmts.extend([
            f"UPDATE sale_order SET partner_id = {kid} WHERE partner_id = {did};",
            f"UPDATE sale_order SET partner_invoice_id = {kid} WHERE partner_invoice_id = {did};",
            f"UPDATE sale_order SET partner_shipping_id = {kid} WHERE partner_shipping_id = {did};",
            f"UPDATE account_move SET partner_id = {kid} WHERE partner_id = {did};",
            f"UPDATE account_move SET partner_shipping_id = {kid} WHERE partner_shipping_id = {did};",
            f"UPDATE account_move_line SET partner_id = {kid} WHERE partner_id = {did};",
            f"UPDATE stock_picking SET partner_id = {kid} WHERE partner_id = {did};",
            f"UPDATE stock_move SET partner_id = {kid} WHERE partner_id = {did};",
            f"UPDATE pos_order SET partner_id = {kid} WHERE partner_id = {did};",
            f"DELETE FROM res_partner_attributes WHERE partner_id = {did};",
            f"UPDATE res_partner SET active = false, uuid = NULL, ref = 'MERGED-{did}-' || COALESCE(ref, '') WHERE id = {did};",
        ])

    updates = []
    if canonical_ref and keep["ref"] != canonical_ref:
        updates.append(f"ref = '{_sql_escape(canonical_ref)}'")
    if canonical_uuid and keep["uuid"] != canonical_uuid:
        updates.append(f"uuid = '{_sql_escape(canonical_uuid)}'")
    if updates:
        sql_stmts.append(f"UPDATE res_partner SET {', '.join(updates)} WHERE id = {keep['id']};")

    sql_stmts.append("COMMIT;")
    _run_odoo_exec("\n".join(sql_stmts))
    return {
        "kept_partner_id": keep["id"],
        "archived_partner_ids": [d["id"] for d in dups],
        "moved_orders": moved_orders,
        "updated_ref": bool(canonical_ref and keep["ref"] != canonical_ref),
    }


def fix_patient(identifier, ensure_patient_fn=None, fetch_encounter_fn=None, get_session_fn=None, replay_fn=None):
    diag = diagnose_patient(identifier)
    actions = []
    patient = diag["patient"]
    partners = diag["partners"]

    if not patient and not partners:
        return {"success": False, "error": f"Patient '{identifier}' not found in OpenMRS or Odoo."}

    canonical_ref = patient["identifier"] if patient else None
    canonical_uuid = patient["uuid"] if patient else None

    if len(partners) > 1 or (patient and len(partners) == 1 and partners[0]["ref"] != canonical_ref):
        mres = _merge_partner_group(partners, canonical_ref=canonical_ref, canonical_uuid=canonical_uuid)
        if mres["archived_partner_ids"]:
            actions.append(
                f"Merged duplicate partner(s) {mres['archived_partner_ids']} into partner #{mres['kept_partner_id']} "
                f"(moved {mres['moved_orders']} order(s)) and set MRN ref='{canonical_ref}'."
            )
        elif mres["updated_ref"]:
            actions.append(f"Updated partner #{mres['kept_partner_id']} MRN ref to '{canonical_ref}'.")
    elif patient and len(partners) == 0 and ensure_patient_fn:
        if ensure_patient_fn(canonical_uuid):
            actions.append(f"Created missing Odoo partner for {patient['name']} ({canonical_ref}).")

    # Replay any encounters that still have orders missing in Odoo
    missing = [o for o in diag["openmrs_orders"] if not o["in_odoo"]]
    if missing and get_session_fn and replay_fn:
        enc_uuids = list(dict.fromkeys(o["encounter_uuid"] for o in missing if o.get("encounter_uuid")))
        base_url, opener = get_session_fn()
        if base_url and opener:
            for enc_uuid in enc_uuids:
                content = f"/openmrs/ws/rest/v1/bahmnicore/bahmniencounter/{enc_uuid}?includeAll=true"
                ok, msg = replay_fn(0, enc_uuid, content, base_url, opener)
                actions.append(f"Replayed encounter {enc_uuid}: {msg}")

    updated = diagnose_patient(identifier)
    return {
        "success": True,
        "actions": actions or ["No changes needed; patient and orders are already aligned."],
        "diagnosis": updated,
    }


def scan_duplicates():
    rows = _run_odoo_psql("""
        SELECT uuid,
               COUNT(*),
               STRING_AGG(id::text || ':' || COALESCE(ref, '') || ':' || COALESCE(name, ''), ' | ' ORDER BY id)
        FROM res_partner
        WHERE active = true AND uuid IS NOT NULL AND uuid != ''
        GROUP BY uuid
        HAVING COUNT(*) > 1
        ORDER BY COUNT(*) DESC, uuid
        LIMIT 25;
    """)
    count_rows = _run_odoo_psql("""
        SELECT COUNT(*),
               COUNT(*) FILTER (WHERE has_lz_diff)
        FROM (
            SELECT uuid,
                   BOOL_OR(ref ~ '^[0-9]+$') AND COUNT(DISTINCT LTRIM(ref, '0')) = 1 AND COUNT(DISTINCT ref) > 1 AS has_lz_diff
            FROM res_partner
            WHERE active = true AND uuid IS NOT NULL AND uuid != ''
            GROUP BY uuid
            HAVING COUNT(*) > 1
        ) t;
    """)
    total_groups = int(count_rows[0][0]) if count_rows else 0
    lz_groups = int(count_rows[0][1]) if count_rows else 0
    sample = [{"uuid": r[0], "count": int(r[1]), "partners": r[2]} for r in rows]
    return {
        "success": True,
        "total_duplicate_groups": total_groups,
        "leading_zero_groups": lz_groups,
        "sample": sample,
    }


def fix_all_duplicates():
    # Fetch all active duplicate UUID groups and their partners
    rows = _run_odoo_psql("""
        WITH dup_uuids AS (
            SELECT uuid
            FROM res_partner
            WHERE active = true AND uuid IS NOT NULL AND uuid != ''
            GROUP BY uuid
            HAVING COUNT(*) > 1
        )
        SELECT rp.uuid, rp.id, COALESCE(rp.ref, ''),
               (SELECT COUNT(*) FROM sale_order so WHERE so.partner_id = rp.id),
               (SELECT COUNT(*) FROM account_move am WHERE am.partner_id = rp.id)
        FROM res_partner rp
        JOIN dup_uuids d ON rp.uuid = d.uuid
        WHERE rp.active = true
        ORDER BY rp.uuid, rp.id;
    """)
    if not rows:
        return {
            "success": True,
            "merged_groups": 0,
            "archived_partners": 0,
            "moved_orders": 0,
            "updated_refs": 0,
        }

    groups = {}
    for r in rows:
        u = r[0]
        groups.setdefault(u, []).append({
            "id": int(r[1]),
            "ref": r[2],
            "sale_order_count": int(r[3]),
            "account_move_count": int(r[4]),
            "uuid": u,
        })

    # Fetch canonical preferred MRN from OpenMRS in batches
    omrs_map = {}
    uuids = list(groups.keys())
    for i in range(0, len(uuids), 300):
        chunk = uuids[i:i + 300]
        in_sql = ",".join(f"'{_sql_escape(u)}'" for u in chunk)
        omrs_rows = _run_openmrs_mysql(f"""
            SELECT per.uuid, pi.identifier
            FROM person per
            JOIN patient_identifier pi ON per.person_id = pi.patient_id AND pi.voided = 0
            WHERE per.uuid IN ({in_sql})
            ORDER BY pi.preferred DESC, pi.patient_identifier_id DESC;
        """)
        for orow in omrs_rows:
            if orow[0] not in omrs_map:
                omrs_map[orow[0]] = orow[1]

    merged_groups = 0
    archived_partners = 0
    moved_orders = 0
    updated_refs = 0

    for u, plist in groups.items():
        canon_ref = omrs_map.get(u)
        mres = _merge_partner_group(plist, canonical_ref=canon_ref, canonical_uuid=u)
        if mres:
            merged_groups += 1
            archived_partners += len(mres["archived_partner_ids"])
            moved_orders += mres["moved_orders"]
            if mres["updated_ref"]:
                updated_refs += 1

    return {
        "success": True,
        "merged_groups": merged_groups,
        "archived_partners": archived_partners,
        "moved_orders": moved_orders,
        "updated_refs": updated_refs,
    }
