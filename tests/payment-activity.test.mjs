import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcilePaymentActivity, sumAllPaymentActivity, sumPaymentActivity } from '../src/lib/payment-activity.ts';

const customerId = { _id: 'customer', name: 'Contact', company: 'Company Ltd' };
const invoice = { _id: 'inv-1', invoiceNumber: 'INV-001', customerId, total: 100000,
  paidAt: '2026-12-16T03:00:00.000Z', paidSource: 'manual' };
const receipt = { _id: 'receipt-1', paymentNumber: 'PAY-001', customerId,
  invoiceId: { _id: invoice._id, invoiceNumber: invoice.invoiceNumber },
  date: '2026-12-15T03:00:00.000Z', amount: 25000, paymentMode: 'bank_transfer', source: 'recorded' };

test('marking an invoice paid reflects its full amount and its known confirmation date', () => {
  const rows = reconcilePaymentActivity([], [invoice]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'invoice_status');
  assert.deepEqual(rows[0].invoiceId, receipt.invoiceId);
  assert.equal(rows[0].amount, 100000);
  assert.equal(rows[0].paymentMode, 'marked_paid');
  assert.equal(rows[0].paymentNumber, null);
  assert.equal(rows[0].date, invoice.paidAt);
});

test('recorded partial payments reduce the status-confirmed balance, without duplicating receipts', () => {
  const rows = reconcilePaymentActivity([receipt], [invoice]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(row => row.amount), [75000, 25000]);
  assert.deepEqual(rows[1], receipt);
  assert.equal(sumPaymentActivity(rows, new Date('2026-12-01'), new Date('2027-01-01')), 100000);
  for (const amount of [100000, 125000]) {
    const full = { ...receipt, amount };
    assert.deepEqual(reconcilePaymentActivity([full], [invoice]), [full]);
  }
});

test('moving status away from Paid removes only the confirmation, preserving recorded receipts', () => {
  assert.deepEqual(reconcilePaymentActivity([receipt], []), [receipt]);
});

test('legacy paid invoices without a receipt are visible but undated; ambiguous partial legacy payments are not inflated', () => {
  const legacy = { ...invoice, paidAt: undefined, paidSource: undefined };
  const rows = reconcilePaymentActivity([], [legacy]);
  assert.equal(rows[0].date, null);
  assert.equal(rows[0].amount, 100000);
  assert.equal(sumPaymentActivity(rows, new Date('2026-12-01'), new Date('2027-01-01')), 0);
  assert.deepEqual(reconcilePaymentActivity([receipt], [legacy]), [receipt]);
  assert.deepEqual(reconcilePaymentActivity([receipt], [{ ...invoice, paidSource: 'payment' }]), [receipt]);
});

test('only linked receipts reduce the confirmed balance and monthly totals respect dates', () => {
  const unlinked = { ...receipt, invoiceId: null };
  const rows = reconcilePaymentActivity([unlinked], [invoice]);
  assert.equal(rows[0].amount, 100000);
  assert.equal(sumPaymentActivity(rows, new Date('2026-12-16'), new Date('2027-01-01')), 100000);
  assert.equal(sumPaymentActivity(rows, new Date('2026-12-01'), new Date('2026-12-16')), 25000);
  assert.equal(sumPaymentActivity(rows, new Date('2027-01-01'), new Date('2027-02-01')), 0);
});

test('a recovered historical paid date populates the status-confirmation row and reporting period', () => {
  const historical = { ...invoice, paidSource: undefined, paidAt: '2026-11-15T00:00:00.000Z' };
  const rows = reconcilePaymentActivity([], [historical]);
  assert.equal(rows[0].date, historical.paidAt);
  assert.equal(sumPaymentActivity(rows, new Date('2026-11-01'), new Date('2026-12-01')), historical.total);
  assert.equal(sumPaymentActivity(rows, new Date('2026-12-01'), new Date('2027-01-01')), 0);
});

test('dashboard Payments Received totals every reconciled row across all dates, including undated legacy payments', () => {
  const historicReceipt = { ...receipt, date: '2025-01-10T00:00:00Z' };
  const legacy = { ...invoice, _id: 'inv-legacy', invoiceNumber: 'INV-OLD', paidAt: undefined,
    paidSource: undefined, total: 20000.33 };
  const rows = reconcilePaymentActivity([historicReceipt], [invoice, legacy]);
  assert.deepEqual(rows.map(row => row.amount), [75000, 25000, 20000.33]);
  assert.equal(sumAllPaymentActivity(rows), 120000.33);
  assert.equal(sumPaymentActivity(rows, new Date('2026-12-01'), new Date('2027-01-01')), 75000);
  assert.equal(sumAllPaymentActivity([]), 0);
  assert.equal(sumAllPaymentActivity([{ ...receipt, amount: 0.1 }, { ...receipt, amount: 0.2 }]), 0.3);
});
