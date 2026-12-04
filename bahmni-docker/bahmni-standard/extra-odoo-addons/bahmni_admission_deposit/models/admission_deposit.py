import json
import logging
import os
import urllib.request
import urllib.error
from odoo import api, fields, models, _
from odoo.exceptions import UserError

_logger = logging.getLogger(__name__)

BILLING_BRIDGE_URL = os.environ.get(
    'BAHMNI_BILLING_BRIDGE_URL',
    'http://billing-bridge:8095/api/internal/sync-visit-status',
)


class AccountPayment(models.Model):
    _inherit = 'account.payment'

    admission_visit_uuid = fields.Char(
        string='Admission Visit UUID',
        index=True,
        help='OpenMRS active IPD visit UUID linked to this deposit or settlement payment.',
    )
    is_admission_deposit = fields.Boolean(
        string='Is Admission Deposit',
        default=False,
    )

    def action_post(self):
        res = super().action_post()
        SaleOrder = self.env['sale.order'].sudo()
        for payment in self:
            if payment.payment_type != 'inbound' or not payment.partner_id:
                continue
            visit_uuid = payment.admission_visit_uuid
            if not visit_uuid:
                # Fallback: attach to partner's latest active admission deposit order
                active_order = SaleOrder.search([
                    ('partner_id', '=', payment.partner_id.id),
                    ('is_admission_deposit_order', '=', True),
                    ('admission_payment_status', 'in', ('PENDING', 'APPROVED', 'EXHAUSTED')),
                    ('state', '!=', 'cancel'),
                ], order='id desc', limit=1)
                if active_order and active_order.visit_uuid:
                    visit_uuid = active_order.visit_uuid
                    payment.admission_visit_uuid = visit_uuid
                    payment.is_admission_deposit = True
            if visit_uuid:
                SaleOrder._recompute_and_sync_visit(payment.partner_id.id, visit_uuid)
        return True if res is None else res


class ResPartner(models.Model):
    _inherit = 'res.partner'

    active_admission_visit_uuid = fields.Char(
        string='Active Admission Visit UUID',
        compute='_compute_admission_summary',
    )
    admission_deposit_paid = fields.Monetary(
        string='Admission Deposit Paid',
        currency_field='currency_id',
        compute='_compute_admission_summary',
    )
    admission_total_consumed = fields.Monetary(
        string='Admission Charges Consumed',
        currency_field='currency_id',
        compute='_compute_admission_summary',
    )
    admission_remaining_deposit = fields.Monetary(
        string='Remaining Admission Deposit',
        currency_field='currency_id',
        compute='_compute_admission_summary',
    )
    admission_payment_status = fields.Selection(
        [
            ('PENDING', 'Pending Deposit'),
            ('APPROVED', 'Approved'),
            ('EXHAUSTED', 'Exhausted (Locked)'),
            ('DISCHARGE_CLEARED', 'Discharge Cleared'),
        ],
        string='Admission Payment Status',
        compute='_compute_admission_summary',
    )

    def _compute_admission_summary(self):
        SaleOrder = self.env['sale.order'].sudo()
        for partner in self:
            order = SaleOrder.search([
                ('partner_id', '=', partner.id),
                ('is_admission_deposit_order', '=', True),
                ('state', '!=', 'cancel'),
            ], order='id desc', limit=1)
            if order:
                partner.active_admission_visit_uuid = order.visit_uuid
                partner.admission_deposit_paid = order.deposit_paid
                partner.admission_total_consumed = order.total_consumed
                partner.admission_remaining_deposit = order.remaining_deposit
                partner.admission_payment_status = order.admission_payment_status
            else:
                partner.active_admission_visit_uuid = False
                partner.admission_deposit_paid = 0.0
                partner.admission_total_consumed = 0.0
                partner.admission_remaining_deposit = 0.0
                partner.admission_payment_status = False


class SaleOrder(models.Model):
    _inherit = 'sale.order'

    visit_uuid = fields.Char(
        string='OpenMRS Visit UUID',
        index=True,
        copy=False,
        help='Active OpenMRS Visit UUID for inpatient admission billing consolidation.',
    )
    is_admission_deposit_order = fields.Boolean(
        string='Admission Deposit Order',
        default=False,
        copy=False,
    )
    admission_payment_status = fields.Selection(
        [
            ('PENDING', 'Pending Deposit'),
            ('APPROVED', 'Approved'),
            ('EXHAUSTED', 'Exhausted (Locked)'),
            ('DISCHARGE_CLEARED', 'Discharge Cleared'),
        ],
        string='Admission Payment Status',
        default='PENDING',
        copy=False,
        index=True,
    )
    deposit_paid = fields.Monetary(
        string='Total Deposit Paid',
        currency_field='currency_id',
        compute='_compute_admission_deposit_balances',
        store=True,
    )
    total_consumed = fields.Monetary(
        string='Total Inpatient Consumed',
        currency_field='currency_id',
        compute='_compute_admission_deposit_balances',
        store=True,
    )
    remaining_deposit = fields.Monetary(
        string='Remaining Deposit Balance',
        currency_field='currency_id',
        compute='_compute_admission_deposit_balances',
        store=True,
    )
    is_deposit_exhausted = fields.Boolean(
        string='Deposit Exhausted',
        compute='_compute_admission_deposit_balances',
        store=True,
    )
    discharge_balance_label = fields.Char(
        string='Discharge Reconciliation',
        compute='_compute_admission_deposit_balances',
    )

    @api.depends('partner_id', 'visit_uuid', 'order_line.price_total', 'amount_total', 'state', 'is_admission_deposit_order')
    def _compute_admission_deposit_balances(self):
        AccountPayment = self.env['account.payment'].sudo()
        SaleOrder = self.env['sale.order'].sudo()
        for order in self:
            if not order.visit_uuid or not order.partner_id:
                order.deposit_paid = 0.0
                order.total_consumed = 0.0
                order.remaining_deposit = 0.0
                order.is_deposit_exhausted = False
                order.discharge_balance_label = 'N/A'
                continue

            payments = AccountPayment.search([
                ('partner_id', '=', order.partner_id.id),
                ('admission_visit_uuid', '=', order.visit_uuid),
                ('payment_type', '=', 'inbound'),
                ('state', '=', 'posted'),
            ])
            paid = sum(payments.mapped('amount'))

            # Sum all non-cancelled inpatient orders for this visit (excluding deposit-only placeholder lines)
            visit_orders = SaleOrder.search([
                ('partner_id', '=', order.partner_id.id),
                ('visit_uuid', '=', order.visit_uuid),
                ('state', '!=', 'cancel'),
            ])
            consumed = 0.0
            for vo in visit_orders:
                if vo.is_admission_deposit_order:
                    # Any clinical/bed lines added beyond the deposit placeholder count as consumed
                    for line in vo.order_line:
                        if line.product_id and line.product_id.default_code != 'ADM_DEPOSIT':
                            consumed += line.price_total
                else:
                    consumed += vo.amount_total

            remaining = paid - consumed
            order.deposit_paid = paid
            order.total_consumed = consumed
            order.remaining_deposit = remaining
            order.is_deposit_exhausted = (remaining <= 0.0) and (paid > 0.0 or consumed > 0.0)

            if remaining > 0.01:
                order.discharge_balance_label = _('Refund Due to Patient: %.2f') % remaining
            elif remaining < -0.01:
                order.discharge_balance_label = _('Remaining Payment Due: %.2f') % abs(remaining)
            else:
                order.discharge_balance_label = _('Settled (0.00)')

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            # Auto-attach active admission visit_uuid for IPD orders synced via odoo-connect
            if not vals.get('visit_uuid') and vals.get('partner_id') and vals.get('care_setting') == 'ipd':
                active_dep = self.sudo().search([
                    ('partner_id', '=', vals['partner_id']),
                    ('is_admission_deposit_order', '=', True),
                    ('admission_payment_status', 'in', ('PENDING', 'APPROVED', 'EXHAUSTED')),
                    ('state', '!=', 'cancel'),
                ], order='id desc', limit=1)
                if active_dep:
                    vals['visit_uuid'] = active_dep.visit_uuid
        orders = super().create(vals_list)
        for order in orders:
            if order.visit_uuid and order.partner_id and not self.env.context.get('skip_deposit_sync'):
                self.sudo()._recompute_and_sync_visit(order.partner_id.id, order.visit_uuid)
        return orders

    def write(self, vals):
        res = super().write(vals)
        if self.env.context.get('skip_deposit_sync'):
            return res
        trigger_fields = {'order_line', 'amount_total', 'state', 'visit_uuid', 'care_setting'}
        if trigger_fields.intersection(vals.keys()):
            seen = set()
            for order in self:
                if order.visit_uuid and order.partner_id:
                    key = (order.partner_id.id, order.visit_uuid)
                    if key not in seen:
                        seen.add(key)
                        self.sudo()._recompute_and_sync_visit(order.partner_id.id, order.visit_uuid)
        return res

    def action_confirm(self):
        res = super().action_confirm()
        for order in self:
            if order.visit_uuid and order.partner_id and not self.env.context.get('skip_deposit_sync'):
                self.sudo()._recompute_and_sync_visit(order.partner_id.id, order.visit_uuid)
        return res

    @api.model
    def _recompute_and_sync_visit(self, partner_id, visit_uuid):
        orders = self.sudo().search([
            ('partner_id', '=', partner_id),
            ('visit_uuid', '=', visit_uuid),
            ('state', '!=', 'cancel'),
        ])
        if not orders:
            return False
        orders._compute_admission_deposit_balances()
        ref = orders[0]
        if ref.admission_payment_status == 'DISCHARGE_CLEARED':
            new_status = 'DISCHARGE_CLEARED'
        elif ref.deposit_paid <= 0.0 and ref.total_consumed <= 0.0:
            new_status = 'PENDING'
        elif ref.remaining_deposit <= 0.0:
            new_status = 'EXHAUSTED'
        else:
            new_status = 'APPROVED'

        orders.with_context(skip_deposit_sync=True).write({
            'admission_payment_status': new_status,
        })
        self._push_status_to_billing_bridge(
            visit_uuid=visit_uuid,
            status=new_status,
            deposit_paid=ref.deposit_paid,
            total_consumed=ref.total_consumed,
            remaining_deposit=ref.remaining_deposit,
        )
        return new_status

    @api.model
    def _push_status_to_billing_bridge(self, visit_uuid, status, deposit_paid, total_consumed, remaining_deposit):
        payload = {
            'visit_uuid': visit_uuid,
            'status': status,
            'deposit_paid': float(deposit_paid or 0.0),
            'total_consumed': float(total_consumed or 0.0),
            'remaining_deposit': float(remaining_deposit or 0.0),
        }
        try:
            req = urllib.request.Request(
                BILLING_BRIDGE_URL,
                data=json.dumps(payload).encode('utf-8'),
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                _logger.info(
                    'Synced admission status %s for visit %s -> HTTP %s',
                    status, visit_uuid, resp.status,
                )
        except Exception as exc:
            _logger.warning(
                'Failed to sync admission status %s for visit %s to %s: %s',
                status, visit_uuid, BILLING_BRIDGE_URL, exc,
            )

    def action_register_admission_deposit(self):
        self.ensure_one()
        return {
            'name': _('Register Admission Deposit / Top-Up'),
            'type': 'ir.actions.act_window',
            'res_model': 'account.payment',
            'view_mode': 'form',
            'target': 'new',
            'context': {
                'default_payment_type': 'inbound',
                'default_partner_type': 'customer',
                'default_partner_id': self.partner_id.id,
                'default_admission_visit_uuid': self.visit_uuid,
                'default_is_admission_deposit': True,
                'default_ref': _('Admission Deposit - %s') % (self.visit_uuid or self.name),
            },
        }

    def action_mark_discharge_cleared(self):
        for order in self:
            order._compute_admission_deposit_balances()
            if abs(order.remaining_deposit) >= 0.01:
                raise UserError(_(
                    'Cannot clear discharge until net balance is settled (0.00). Current status: %s'
                ) % order.discharge_balance_label)
            order.with_context(skip_deposit_sync=True).write({
                'admission_payment_status': 'DISCHARGE_CLEARED',
            })
            if order.visit_uuid:
                self._push_status_to_billing_bridge(
                    visit_uuid=order.visit_uuid,
                    status='DISCHARGE_CLEARED',
                    deposit_paid=order.deposit_paid,
                    total_consumed=order.total_consumed,
                    remaining_deposit=order.remaining_deposit,
                )
        return True
