import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateLineAmount, calculateInvoiceTotals } from '../src/lib/invoice.ts';

test('amount follows quantity and rate, including fractional rates and quantities', () => {
  assert.equal(calculateLineAmount(3, 2500), 7500);
  assert.equal(calculateLineAmount(1.5, 12.5), 18.75);
  assert.equal(calculateLineAmount(1, 1.005), 1.01);
  assert.equal(calculateLineAmount(1, 10.075), 10.08);
  assert.equal(calculateLineAmount(1, 0), 0);
});

test('subtotal and total use rounded amounts rather than client-supplied values', () => {
  const result = calculateInvoiceTotals([
    { description: 'First', quantity: 2, rate: 100, amount: 999 },
    { description: 'Second', quantity: 3, rate: 0.335, amount: 1 },
  ], 5.12);
  assert.deepEqual(result.items.map(item => item.amount), [200, 1.01]);
  assert.equal(result.subtotal, 201.01);
  assert.equal(result.tax, 5.12);
  assert.equal(result.total, 206.13);
});

test('invalid inputs and unsafe totals cannot be persisted', () => {
  for (const [quantity, rate] of [[0, 5], [1, -5], [NaN, 5], [1, Infinity], [1e20, 5]]) {
    assert.ok(Number.isNaN(calculateLineAmount(quantity, rate)));
  }
  assert.ok(Number.isNaN(calculateInvoiceTotals([{ description: 'Invalid', quantity: 1, rate: 5 }], -1).total));
});

const validInvoice = {
  invoiceNumber: 'INV-001',
  customerId: '507f1f77bcf86cd799439011',
  date: '2026-12-16',
  dueDate: '2027-01-15',
  isRecurring: false,
  items: [{ description: 'Service', quantity: 3, rate: 100 }],
  tax: 0,
  notes: '',
};

test('invoice schema validates edit/create fields and ignores non-editable data', async () => {
  const { invoiceSchema } = await import('../src/lib/invoice-schema.ts');
  const parsed = invoiceSchema.parse({
    ...validInvoice,
    organizationId: 'another-tenant',
    status: 'paid',
    total: 1,
    items: [{ ...validInvoice.items[0], amount: 1 }],
  });
  assert.equal(parsed.organizationId, undefined);
  assert.equal(parsed.status, "paid");
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, status: "invalid" }).success, false);
  assert.equal(parsed.total, undefined);
  assert.equal(parsed.items[0].amount, undefined);
  assert.equal(calculateInvoiceTotals(parsed.items, parsed.tax).total, 300);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, customerId: 'invalid' }).success, false);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, dueDate: '2026-02-30' }).success, false);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, items: [] }).success, false);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, isRecurring: true }).success, false);
  assert.equal(invoiceSchema.safeParse({ ...validInvoice, isRecurring: true, recurringInterval: 'monthly' }).success, true);
});
