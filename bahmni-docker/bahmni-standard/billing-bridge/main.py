import asyncio
import json
import logging
import os
import xmlrpc.client
from typing import Dict, Optional

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("bahmni-billing-bridge")

OPENMRS_URL = os.getenv("OPENMRS_URL", "http://openmrs:8080/openmrs").rstrip("/")
OPENMRS_USER = os.getenv("OPENMRS_USER", "admin")
OPENMRS_PASS = os.getenv("OPENMRS_PASS", "Admin123")
ATTR_TYPE_UUID = os.getenv(
    "ADMISSION_PAYMENT_STATUS_ATTR_UUID",
    "a1d2e3f4-5b6c-4d7e-8f9a-0b1c2d3e4f50",
)

ODOO_URL = os.getenv("ODOO_URL", "http://odoo:8069").rstrip("/")
ODOO_DB = os.getenv("ODOO_DB", "odoo")
ODOO_USER = os.getenv("ODOO_USER", "emrsync")
ODOO_PASS = os.getenv("ODOO_PASS", "Admin123")
DEFAULT_DEPOSIT_AMOUNT = float(os.getenv("DEFAULT_ADMISSION_DEPOSIT", "5000.0"))

app = FastAPI(title="Bahmni Billing Bridge", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class InitiateDepositRequest(BaseModel):
    patient_uuid: str
    patient_name: Optional[str] = None
    patient_identifier: Optional[str] = None
    visit_uuid: str
    ward_name: Optional[str] = None
    deposit_amount: Optional[float] = None


class SyncVisitStatusRequest(BaseModel):
    visit_uuid: str
    status: str


class TransferVisitDepositRequest(BaseModel):
    from_visit_uuid: str
    to_visit_uuid: str
    deposit_paid: float = 0.0
    total_consumed: float = 0.0
    remaining_deposit: float = 0.0


class DischargeSummaryRequest(BaseModel):
    visit_uuid: str
    patient_uuid: Optional[str] = None


def _odoo_rpc():
    common = xmlrpc.client.ServerProxy(f"{ODOO_URL}/xmlrpc/2/common", allow_none=True)
    uid = common.authenticate(ODOO_DB, ODOO_USER, ODOO_PASS, {})
    if not uid:
        raise HTTPException(status_code=502, detail="Failed to authenticate with Odoo XML-RPC")
    models = xmlrpc.client.ServerProxy(f"{ODOO_URL}/xmlrpc/2/object", allow_none=True)
    return uid, models


_visit_status_locks: Dict[str, asyncio.Lock] = {}


async def _set_openmrs_visit_status(visit_uuid: str, status_value: str) -> None:
    lock = _visit_status_locks.setdefault(visit_uuid, asyncio.Lock())
    async with lock:
        auth = (OPENMRS_USER, OPENMRS_PASS)
        async with httpx.AsyncClient(timeout=15.0) as client:
            v_resp = await client.get(
                f"{OPENMRS_URL}/ws/rest/v1/visit/{visit_uuid}?v=custom:(uuid,attributes:(uuid,value,voided,attributeType:(uuid,display)))",
                auth=auth,
            )
            if v_resp.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail=f"OpenMRS visit lookup failed ({v_resp.status_code}): {v_resp.text}",
                )
            visit_data = v_resp.json()
            existing_uuids = [
                attr.get("uuid")
                for attr in visit_data.get("attributes", [])
                if not attr.get("voided")
                and (attr.get("attributeType") or {}).get("uuid") == ATTR_TYPE_UUID
                and attr.get("uuid")
            ]

            for extra_uuid in existing_uuids[1:]:
                await client.delete(
                    f"{OPENMRS_URL}/ws/rest/v1/visit/{visit_uuid}/attribute/{extra_uuid}",
                    auth=auth,
                )

            if existing_uuids:
                r = await client.post(
                    f"{OPENMRS_URL}/ws/rest/v1/visit/{visit_uuid}/attribute/{existing_uuids[0]}",
                    auth=auth,
                    json={"value": status_value},
                )
            else:
                r = await client.post(
                    f"{OPENMRS_URL}/ws/rest/v1/visit/{visit_uuid}/attribute",
                    auth=auth,
                    json={"attributeType": ATTR_TYPE_UUID, "value": status_value},
                )
            if r.status_code >= 400:
                raise HTTPException(
                    status_code=502,
                    detail=f"Failed to update OpenMRS visit attribute ({r.status_code}): {r.text}",
                )


async def _get_openmrs_visit_status(visit_uuid: str) -> Optional[str]:
    auth = (OPENMRS_USER, OPENMRS_PASS)
    async with httpx.AsyncClient(timeout=10.0) as client:
        v_resp = await client.get(
            f"{OPENMRS_URL}/ws/rest/v1/visit/{visit_uuid}?v=custom:(uuid,attributes:(uuid,value,voided,attributeType:(uuid,display)))",
            auth=auth,
        )
        if v_resp.status_code != 200:
            return None
        for attr in v_resp.json().get("attributes", []):
            if not attr.get("voided") and (attr.get("attributeType") or {}).get("uuid") == ATTR_TYPE_UUID:
                return attr.get("value")
    return None


def _ensure_odoo_deposit_product(uid: int, models) -> int:
    ids = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "product.product", "search",
        [[("default_code", "=", "ADM_DEPOSIT")]], {"limit": 1},
    )
    if ids:
        return ids[0]
    tmpl_id = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "product.template", "create",
        [{
            "name": "Admission Advance Deposit",
            "default_code": "ADM_DEPOSIT",
            "type": "service",
            "list_price": DEFAULT_DEPOSIT_AMOUNT,
            "sale_ok": True,
            "purchase_ok": False,
        }],
    )
    prod_ids = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "product.product", "search",
        [[("product_tmpl_id", "=", tmpl_id)]], {"limit": 1},
    )
    return prod_ids[0]


def _fetch_openmrs_patient_sync(patient_uuid: str) -> tuple[Optional[str], Optional[str]]:
    try:
        with httpx.Client(timeout=10.0) as client:
            r = client.get(
                f"{OPENMRS_URL}/ws/rest/v1/patient/{patient_uuid}?v=custom:(uuid,identifiers:(identifier,preferred),person:(display))",
                auth=(OPENMRS_USER, OPENMRS_PASS),
            )
            if r.status_code == 200:
                pdata = r.json()
                pname = (pdata.get("person") or {}).get("display")
                idents = pdata.get("identifiers") or []
                pref = next((i.get("identifier") for i in idents if i.get("preferred")), None)
                ident = pref or (idents[0].get("identifier") if idents else None)
                return pname, ident
    except Exception as exc:
        logger.warning("OpenMRS patient lookup failed for %s: %s", patient_uuid, exc)
    return None, None


def _find_or_create_partner(uid: int, models, req: InitiateDepositRequest) -> int:
    pname = req.patient_name
    pident = req.patient_identifier
    if not pname or not pident:
        omrs_name, omrs_ident = _fetch_openmrs_patient_sync(req.patient_uuid)
        pname = pname or omrs_name
        pident = pident or omrs_ident

    domain = [("uuid", "=", req.patient_uuid)]
    ids = models.execute_kw(ODOO_DB, uid, ODOO_PASS, "res.partner", "search", [domain], {"limit": 1})
    if ids:
        existing = models.execute_kw(ODOO_DB, uid, ODOO_PASS, "res.partner", "read", [ids], {"fields": ["name", "ref"]})[0]
        upd = {}
        if pname and (not existing.get("name") or existing.get("name") == req.patient_uuid):
            upd["name"] = pname
        if pident and not existing.get("ref"):
            upd["ref"] = pident
        if upd:
            models.execute_kw(ODOO_DB, uid, ODOO_PASS, "res.partner", "write", [ids, upd])
        return ids[0]
    if pident:
        ids = models.execute_kw(
            ODOO_DB, uid, ODOO_PASS, "res.partner", "search",
            [[("ref", "=", pident)]], {"limit": 1},
        )
        if ids:
            upd = {"uuid": req.patient_uuid}
            if pname:
                upd["name"] = pname
            models.execute_kw(ODOO_DB, uid, ODOO_PASS, "res.partner", "write", [ids, upd])
            return ids[0]
    vals = {
        "name": pname or pident or req.patient_uuid,
        "uuid": req.patient_uuid,
        "customer_rank": 1,
    }
    if pident:
        vals["ref"] = pident
    return models.execute_kw(ODOO_DB, uid, ODOO_PASS, "res.partner", "create", [vals])


def _get_default_shop_id(uid: int, models) -> Optional[int]:
    try:
        shops = models.execute_kw(
            ODOO_DB, uid, ODOO_PASS, "sale.shop", "search",
            [[("name", "=", "Admission Deposit")]], {"limit": 1},
        )
        if shops:
            return shops[0]
        # Auto-create Admission Deposit shop if missing
        wh = models.execute_kw(ODOO_DB, uid, ODOO_PASS, "stock.warehouse", "search", [[]], {"limit": 1})
        pl = models.execute_kw(ODOO_DB, uid, ODOO_PASS, "product.pricelist", "search", [[]], {"limit": 1})
        if wh and pl:
            return models.execute_kw(
                ODOO_DB, uid, ODOO_PASS, "sale.shop", "create",
                [{"name": "Admission Deposit", "warehouse_id": wh[0], "pricelist_id": pl[0]}],
            )
        shops = models.execute_kw(ODOO_DB, uid, ODOO_PASS, "sale.shop", "search", [[]], {"limit": 1})
        return shops[0] if shops else None
    except Exception:
        return None


def _get_admission_bypass_config() -> tuple[bool, set[str]]:
    adt_path = os.getenv("ADT_APP_JSON_PATH", "/etc/bahmni_config/openmrs/apps/adt/app.json")
    try:
        with open(adt_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        p_cfg = (data.get("config") or {}).get("paymentConfig") or {}
        global_bypass = bool(p_cfg.get("bypass admission fee", False))
        locs = {str(x).strip().lower() for x in (p_cfg.get("bypass admission locations") or []) if x}
        return global_bypass, locs
    except Exception:
        return False, set()


async def _is_visit_admission_bypassed(visit_uuid: str, ward_name: Optional[str] = None) -> bool:
    global_bypass, locs = _get_admission_bypass_config()
    if global_bypass:
        return True
    if not locs:
        return False
    if ward_name and ward_name.strip().lower() in locs:
        return True
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.get(
                f"{OPENMRS_URL}/ws/rest/v1/visit/{visit_uuid}?v=custom:(uuid,location:(uuid,display))",
                auth=(OPENMRS_USER, OPENMRS_PASS),
            )
            if r.status_code == 200:
                loc = r.json().get("location") or {}
                if (loc.get("uuid") or "").strip().lower() in locs or (loc.get("display") or "").strip().lower() in locs:
                    return True
    except Exception:
        pass
    return False


@app.get("/health")
async def health():
    return {"status": "ok", "service": "bahmni-billing-bridge"}


@app.post("/api/admission-deposit/initiate")
async def initiate_admission_deposit(req: InitiateDepositRequest):
    if await _is_visit_admission_bypassed(req.visit_uuid, req.ward_name):
        await _set_openmrs_visit_status(req.visit_uuid, "APPROVED")
        return {
            "success": True,
            "bypassed": True,
            "visit_uuid": req.visit_uuid,
            "status": "APPROVED",
            "order_id": None,
            "order_name": "BYPASSED",
        }

    uid, models = _odoo_rpc()
    existing = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "sale.order", "search_read",
        [[("visit_uuid", "=", req.visit_uuid), ("is_admission_deposit_order", "=", True), ("state", "!=", "cancel")]],
        {"fields": ["id", "name", "admission_payment_status", "deposit_paid", "remaining_deposit"], "limit": 1},
    )
    if existing:
        existing_status = existing[0].get("admission_payment_status", "PENDING")
        await _set_openmrs_visit_status(req.visit_uuid, existing_status)
        return {
            "success": True,
            "visit_uuid": req.visit_uuid,
            "status": existing_status,
            "order_id": existing[0]["id"],
            "order_name": existing[0]["name"],
        }

    await _set_openmrs_visit_status(req.visit_uuid, "PENDING")

    partner_id = _find_or_create_partner(uid, models, req)
    product_id = _ensure_odoo_deposit_product(uid, models)
    deposit_amt = req.deposit_amount if req.deposit_amount is not None else DEFAULT_DEPOSIT_AMOUNT
    shop_id = _get_default_shop_id(uid, models)

    order_vals = {
        "partner_id": partner_id,
        "user_id": uid,
        "visit_uuid": req.visit_uuid,
        "care_setting": "ipd",
        "is_admission_deposit_order": True,
        "admission_payment_status": "PENDING",
        "note": f"Admission Advance Deposit ({req.ward_name or 'IPD'}) - Visit {req.visit_uuid}",
        "order_line": [(0, 0, {
            "product_id": product_id,
            "name": f"Admission Advance Deposit - {req.ward_name or 'Inpatient Ward'}",
            "product_uom_qty": 1.0,
            "price_unit": deposit_amt,
        })],
    }
    if shop_id:
        order_vals["shop_id"] = shop_id

    order_id = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "sale.order", "create", [order_vals],
    )
    order_data = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "sale.order", "read", [[order_id]], {"fields": ["name"]},
    )
    return {
        "success": True,
        "visit_uuid": req.visit_uuid,
        "status": "PENDING",
        "order_id": order_id,
        "order_name": order_data[0]["name"] if order_data else str(order_id),
    }


@app.post("/api/internal/sync-visit-status")
async def sync_visit_status(req: SyncVisitStatusRequest):
    allowed = {"PENDING", "APPROVED", "EXHAUSTED", "DISCHARGE_CLEARED"}
    if req.status not in allowed:
        raise HTTPException(status_code=400, detail=f"Invalid status {req.status}")
    await _set_openmrs_visit_status(req.visit_uuid, req.status)
    return {"success": True, "visit_uuid": req.visit_uuid, "status": req.status}


@app.post("/api/admission-deposit/transfer-visit")
async def transfer_admission_deposit_visit(req: TransferVisitDepositRequest):
    if not req.from_visit_uuid or not req.to_visit_uuid or req.from_visit_uuid == req.to_visit_uuid:
        return {"success": True, "transferred": 0}
    uid, models = _odoo_rpc()
    orders = models.execute_kw(
        ODOO_DB, uid, ODOO_PASS, "sale.order", "search_read",
        [[("visit_uuid", "=", req.from_visit_uuid), ("is_admission_deposit_order", "=", True), ("state", "!=", "cancel")]],
        {"fields": ["id", "name", "admission_payment_status"]},
    )
    if orders:
        order_ids = [o["id"] for o in orders]
        models.execute_kw(
            ODOO_DB, uid, ODOO_PASS, "sale.order", "write",
            [order_ids, {"visit_uuid": req.to_visit_uuid}],
        )
        status = orders[0].get("admission_payment_status") or "PENDING"
        await _set_openmrs_visit_status(req.to_visit_uuid, status)
        return {"success": True, "transferred": len(order_ids), "status": status}
    from_status = await _get_openmrs_visit_status(req.from_visit_uuid)
    if from_status in {"APPROVED", "DISCHARGE_CLEARED", "PENDING", "EXHAUSTED"}:
        await _set_openmrs_visit_status(req.to_visit_uuid, from_status)
    return {"success": True, "transferred": 0, "status": from_status}


@app.get("/api/admission-balance/{visit_uuid}")
async def get_admission_balance(visit_uuid: str):
    if await _is_visit_admission_bypassed(visit_uuid):
        return {
            "visit_uuid": visit_uuid,
            "has_admission_deposit": True,
            "bypassed": True,
            "status": "APPROVED",
            "deposit_paid": 0.0,
            "total_consumed": 0.0,
            "remaining_deposit": 0.0,
            "balance_type": "SETTLED",
            "balance_amount": 0.0,
            "is_exhausted": False,
            "is_pending": False,
            "is_approved": True,
            "is_discharge_cleared": True,
            "order_names": [],
        }
    openmrs_status = await _get_openmrs_visit_status(visit_uuid)
    orders = []
    try:
        uid, models = _odoo_rpc()
        orders = models.execute_kw(
            ODOO_DB, uid, ODOO_PASS, "sale.order", "search_read",
            [[("visit_uuid", "=", visit_uuid), ("state", "!=", "cancel")]],
            {
                "fields": [
                    "id", "name", "admission_payment_status",
                    "deposit_paid", "total_consumed", "remaining_deposit",
                    "is_deposit_exhausted", "is_admission_deposit_order",
                ],
                "order": "is_admission_deposit_order desc, id asc",
            },
        )
    except Exception as exc:
        logger.warning("Odoo balance lookup failed for %s: %s", visit_uuid, exc)

    if not orders:
        status = openmrs_status or "NONE"
        return {
            "visit_uuid": visit_uuid,
            "has_admission_deposit": bool(openmrs_status),
            "status": status,
            "deposit_paid": 0.0,
            "total_consumed": 0.0,
            "remaining_deposit": 0.0,
            "balance_type": "SETTLED",
            "balance_amount": 0.0,
            "is_exhausted": status == "EXHAUSTED",
            "is_pending": status == "PENDING",
            "is_approved": status == "APPROVED",
            "is_discharge_cleared": status == "DISCHARGE_CLEARED",
            "order_names": [],
        }

    primary = orders[0]
    deposit_paid = float(primary.get("deposit_paid", 0.0) or 0.0)
    total_consumed = float(primary.get("total_consumed", 0.0) or 0.0)
    remaining = float(primary.get("remaining_deposit", 0.0) or 0.0)
    status = openmrs_status or primary.get("admission_payment_status") or "PENDING"

    if remaining > 0.01:
        balance_type = "REFUND_DUE"
        balance_amount = round(remaining, 2)
    elif remaining < -0.01:
        balance_type = "PAYMENT_DUE"
        balance_amount = round(abs(remaining), 2)
    else:
        balance_type = "SETTLED"
        balance_amount = 0.0

    return {
        "visit_uuid": visit_uuid,
        "has_admission_deposit": True,
        "status": status,
        "deposit_paid": round(deposit_paid, 2),
        "total_consumed": round(total_consumed, 2),
        "remaining_deposit": round(remaining, 2),
        "balance_type": balance_type,
        "balance_amount": balance_amount,
        "is_exhausted": status == "EXHAUSTED",
        "is_pending": status == "PENDING",
        "is_approved": status == "APPROVED",
        "is_discharge_cleared": status == "DISCHARGE_CLEARED",
        "order_names": [o["name"] for o in orders],
    }


@app.post("/api/admission-deposit/discharge-summary")
async def discharge_summary(req: DischargeSummaryRequest):
    bal = await get_admission_balance(req.visit_uuid)
    if bal["balance_type"] == "REFUND_DUE":
        summary_text = f"Refund Due to Patient: {bal['balance_amount']:.2f}"
    elif bal["balance_type"] == "PAYMENT_DUE":
        summary_text = f"Remaining Payment Due: {bal['balance_amount']:.2f}"
    else:
        summary_text = "Settled (0.00)"
    bal["summary_text"] = summary_text
    bal["can_release_bed"] = bal["is_discharge_cleared"]
    return bal
