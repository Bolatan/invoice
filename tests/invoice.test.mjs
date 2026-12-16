import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
      throw error;
    }
  },
});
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

test('percentage and fixed tax are calculated from the rounded line subtotal', () => {
  const items = [{ description: 'Service', quantity: 2, rate: 50000 }];
  const percentage = calculateInvoiceTotals(items, { taxMode: 'percentage', taxValue: 7.5 });
  assert.equal(percentage.tax, 7500);
  assert.equal(percentage.total, 107500);
  assert.equal(calculateInvoiceTotals(items, { taxMode: 'fixed', taxValue: 2500 }).total, 102500);
  assert.equal(calculateInvoiceTotals(items, { taxMode: 'percentage', taxValue: 0 }).total, 100000);
  const fractional = calculateInvoiceTotals([{ description: 'Service', quantity: 1, rate: 10.075 }],
    { taxMode: 'percentage', taxValue: 7.5 });
  assert.equal(fractional.subtotal, 10.08);
  assert.equal(fractional.tax, 0.76);
  assert.equal(fractional.total, 10.84);
  for (const tax of [{ taxMode: 'percentage', taxValue: 101 }, { taxMode: 'fixed', taxValue: -1 },
    { taxMode: 'percentage', taxValue: NaN }, { taxMode: 'unknown', taxValue: 5 }]) {
    assert.ok(Number.isNaN(calculateInvoiceTotals(items, tax).total));
  }
});

test('tax settings validate percentage, fixed values, and paired invoice fields', async () => {
  const { taxConfigSchema } = await import('../src/lib/tax.ts');
  const { invoiceSchema } = await import('../src/lib/invoice-schema.ts');
  for (const config of [{ taxMode: 'percentage', taxValue: 7.5 }, { taxMode: 'fixed', taxValue: 2500 },
    { taxMode: 'percentage', taxValue: 100 }, { taxMode: 'percentage', taxValue: 0 }]) {
    assert.equal(taxConfigSchema.safeParse(config).success, true);
    assert.equal(invoiceSchema.safeParse({ ...validInvoice, ...config }).success, true);
  }
  for (const config of [{ taxMode: 'percentage', taxValue: 100.1 }, { taxMode: 'fixed', taxValue: -1 },
    { taxMode: 'fixed', taxValue: '20' }, { taxMode: 'fixed' }, { taxValue: 20 }]) {
    assert.equal(taxConfigSchema.safeParse(config).success, false);
    assert.equal(invoiceSchema.safeParse({ ...validInvoice, ...config }).success, false);
  }
});

test('subscription start and end are independent optional calendar dates with chronological validation', async () => {
  const { invoiceSchema } = await import('../src/lib/invoice-schema.ts');
  for (const dates of [{}, { subscriptionStartDate: '' }, { subscriptionEndDate: null },
    { subscriptionStartDate: '2026-12-16' }, { subscriptionEndDate: '2027-12-15' },
    { subscriptionStartDate: '2026-12-16', subscriptionEndDate: '2026-12-16' },
    { subscriptionStartDate: '2026-12-16', subscriptionEndDate: '2027-12-15' }]) {
    assert.equal(invoiceSchema.safeParse({ ...validInvoice, ...dates }).success, true);
  }
  for (const dates of [{ subscriptionStartDate: '2026-02-30' }, { subscriptionEndDate: 'tomorrow' },
    { subscriptionStartDate: '2026-12-16T10:00:00Z' },
    { subscriptionStartDate: '2027-01-01', subscriptionEndDate: '2026-12-31' }]) {
    assert.equal(invoiceSchema.safeParse({ ...validInvoice, ...dates }).success, false);
  }
});
