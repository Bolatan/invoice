import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) {
      return next(new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href, context);
    }
    if (specifier === 'next/server') return next('next/server.js', context);
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) return next(specifier + '.ts', context);
      throw error;
    }
  },
});

const { default: Organization } = await import('../src/models/Organization.ts');
const { default: Invoice } = await import('../src/models/Invoice.ts');
const { default: TaxSetting } = await import('../src/models/TaxSetting.ts');
const { GET: GET_TAX, PUT: PUT_TAX } = await import('../src/app/[tenant]/api/taxes/route.ts');
const { default: Customer } = await import('../src/models/Customer.ts');
const { GET, POST, PUT } = await import('../src/app/[tenant]/api/invoices/route.ts');
const { default: Payment } = await import('../src/models/Payment.ts');
const { GET: GET_PAYMENT, POST: POST_PAYMENT, PATCH: PATCH_PAYMENT } = await import('../src/app/[tenant]/api/payments/route.ts');
const { POST: EMAIL } = await import('../src/app/[tenant]/api/email/route.ts');

const organizationId = '507f1f77bcf86cd799439010';
const customerId = '507f1f77bcf86cd799439011';
const invoiceId = '507f1f77bcf86cd799439012';
const ctx = { params: Promise.resolve({ tenant: 'test' }) };
const validInvoice = {
  invoiceNumber: 'INV-001', customerId,
  date: '2026-12-16', dueDate: '2027-01-15',
  isRecurring: false,
  items: [{ description: 'Service', quantity: 3, rate: 100, amount: 1 }],
  total: 1, subtotal: 1,
  notes: 'Test',
};

const request = body => new Request('http://localhost/test/api/invoices', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function mockOrganization(t) {
  // Exercise the route logic without a database connection.
  global.mongoose.conn = mongoose;
  t.mock.method(TaxSetting, 'findOne', async () => null);
  t.mock.method(Organization, 'findOne', async ({ slug }) => {
    assert.equal(slug, 'test');
    return { _id: organizationId };
  });
}

test('create and edit use tenant-scoped queries and recalculate saved totals', async t => {
  mockOrganization(t);
  t.mock.method(Customer, 'findOne', async query => {
    assert.deepEqual(query, { _id: customerId, organizationId });
    return { _id: customerId };
  });
  t.mock.method(Invoice, 'create', async fields => {
    assert.equal(fields.organizationId, organizationId);
    assert.equal(fields.status, undefined);
    return fields;
  });
  const created = await POST(request({ ...validInvoice, organizationId: 'other', status: 'paid' }), ctx);
  assert.equal(created.status, 201);
  assert.equal((await created.json()).total, 300);

  let edits;
  const record = {
    _id: invoiceId, status: 'paid', tax: 12,
    set: fields => { edits = fields; },
    save: async () => {},
  };
  t.mock.method(Invoice, 'findOne', async query => {
    assert.deepEqual(query, { _id: invoiceId, organizationId });
    return record;
  });
  const updated = await PUT(request({ ...validInvoice, id: invoiceId }), ctx);
  assert.equal(updated.status, 200);
  assert.equal(edits.total, 312);
  assert.equal(edits.items[0].amount, 300);
  assert.equal(edits.status, undefined);
  assert.equal(edits.organizationId, undefined);
  assert.equal(record.status, 'paid');
  for (const status of ['draft', 'sent', 'paid', 'overdue', 'cancelled']) {
    assert.equal((await PUT(request({ ...validInvoice, id: invoiceId, status }), ctx)).status, 200);
    assert.equal(edits.status, status);
  }
  assert.equal((await PUT(request({ ...validInvoice, id: invoiceId, status: 'invalid' }), ctx)).status, 400);
  t.mock.method(Invoice, 'findOne', async () => null);
  assert.equal((await PUT(request({ ...validInvoice, id: invoiceId }), ctx)).status, 404);
});

test('invoice email looks up the saved recipient and updates draft status only after SMTP acceptance', async t => {
  mockOrganization(t);
  const names = ['EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_USER', 'EMAIL_PASS', 'EMAIL_FROM'];
  const original = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => {
    for (const name of names) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  });
  for (const name of names) delete process.env[name];

  let record = { ...validInvoice, items: [{ description: 'Service', quantity: 3, rate: 100, amount: 300 }], total: 300, subtotal: 300, tax: 0, status: 'draft',
    subscriptionStartDate: new Date('2026-12-16'), subscriptionEndDate: new Date('2027-12-15') };
  t.mock.method(Invoice, 'findOne', async query => {
    assert.deepEqual(query, { _id: invoiceId, organizationId });
    return record;
  });
  t.mock.method(Customer, 'findOne', async query => {
    assert.deepEqual(query, { _id: customerId, organizationId });
    return { name: 'Customer Contact', company: 'Customer Company Ltd', email: 'customer@example.invalid' };
  });
  const statusUpdate = t.mock.method(Invoice, 'updateOne', async (query, update) => {
    assert.deepEqual(query, { _id: invoiceId, organizationId, status: 'draft' });
    assert.deepEqual(update, { $set: { status: 'sent' } });
  });

  const body = { invoiceId, to: 'wrong@example.invalid', amount: 1, status: 'paid', customerCompany: 'Spoofed Company', subscriptionStartDate: '2000-01-01' };
  assert.equal((await EMAIL(request(body), ctx)).status, 503);
  assert.equal(statusUpdate.mock.callCount(), 0);

  Object.assign(process.env, {
    EMAIL_HOST: 'smtp.example.invalid', EMAIL_PORT: '587',
    EMAIL_USER: 'sender@example.invalid', EMAIL_PASS: 'test-password',
  });
  let accepted = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async message => {
      assert.equal(message.to, 'customer@example.invalid');
      assert.match(message.text, /300.00/);
      assert.equal(message.attachments[0].content.includes('(PAID)'), record.status === 'paid');
      assert.ok(message.attachments[0].content.includes('Bill To: Customer Company Ltd'));
      assert.ok(message.attachments[0].content.includes('9 Bunmitola Adeboye St,'));
      assert.ok(message.attachments[0].content.includes('Phone: +2348033871450'));
      assert.ok(!message.attachments[0].content.includes('Customer Contact'));
      assert.ok(!message.attachments[0].content.includes('Spoofed Company'));
      assert.ok(message.attachments[0].content.includes('Subscription Start Date: 2026-12-16'));
      assert.ok(message.attachments[0].content.includes('Subscription End Date: 2027-12-15'));
      assert.ok(!message.attachments[0].content.includes('2000-01-01'));
      return { accepted };
    },
  }));
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal((await EMAIL(request(body), ctx)).status, 502);
  } finally {
    console.error = originalError;
  }
  assert.equal(statusUpdate.mock.callCount(), 0);

  accepted = ['customer@example.invalid'];
  assert.equal((await EMAIL(request(body), ctx)).status, 200);
  assert.equal(statusUpdate.mock.callCount(), 1);

  // The attachment uses the database status, never a caller-supplied status.
  record.status = 'paid';
  assert.equal((await EMAIL(request({ ...body, status: 'draft' }), ctx)).status, 200);
  // The status update remains limited to drafts and cannot demote a paid invoice.
  assert.equal(statusUpdate.mock.callCount(), 2);

  record = null;
  assert.equal((await EMAIL(request(body), ctx)).status, 404);
  assert.equal(statusUpdate.mock.callCount(), 2);
});

test('tax API returns tenant defaults and persists validated settings only for that organization', async t => {
  mockOrganization(t);
  let stored;
  t.mock.method(TaxSetting, 'findOne', async query => {
    assert.deepEqual(query, { organizationId });
    return stored ?? null;
  });
  const get = () => GET_TAX(request({}), ctx);
  assert.deepEqual(await (await get()).json(), { taxMode: 'percentage', taxValue: 0 });
  const write = t.mock.method(TaxSetting, 'findOneAndUpdate', async (query, update, options) => {
    assert.deepEqual(query, { organizationId });
    assert.deepEqual(update.$setOnInsert, { organizationId });
    assert.equal(options.upsert, true);
    stored = update.$set;
  });
  for (const config of [{ taxMode: 'percentage', taxValue: 7.5 }, { taxMode: 'fixed', taxValue: 2500 }]) {
    const saved = await PUT_TAX(request({ ...config, organizationId: 'other' }), ctx);
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), config);
    assert.deepEqual(await (await get()).json(), config);
  }
  for (const config of [{ taxMode: 'percentage', taxValue: 101 }, { taxMode: 'fixed', taxValue: -10 }, {}]) {
    assert.equal((await PUT_TAX(request(config), ctx)).status, 400);
  }
  assert.equal(write.mock.callCount(), 2);
  t.mock.method(Organization, 'findOne', async () => null);
  assert.equal((await get()).status, 404);
  assert.equal((await PUT_TAX(request({ taxMode: 'fixed', taxValue: 10 }), ctx)).status, 404);
});

test('new invoices use the organization tax and edits retain the saved mode and value unless overridden', async t => {
  mockOrganization(t);
  let defaultTax = { taxMode: 'percentage', taxValue: 7.5 };
  t.mock.method(TaxSetting, 'findOne', async query => {
    assert.deepEqual(query, { organizationId });
    return defaultTax;
  });
  t.mock.method(Customer, 'findOne', async () => ({ _id: customerId }));
  t.mock.method(Invoice, 'create', async fields => fields);
  const created = await POST(request(validInvoice), ctx);
  assert.equal(created.status, 201);
  const record = await created.json();
  assert.deepEqual([record.taxMode, record.taxValue, record.tax, record.total], ['percentage', 7.5, 22.5, 322.5]);
  defaultTax = { taxMode: 'percentage', taxValue: 20 };
  t.mock.method(Invoice, 'findOne', async () => ({
    ...record, _id: invoiceId,
    set: fields => Object.assign(record, fields),
    save: async () => {},
  }));
  const updated = await PUT(request({ ...validInvoice, id: invoiceId, items: [{ description: 'Service', quantity: 2, rate: 100 }], tax: 999 }), ctx);
  assert.equal(updated.status, 200);
  assert.deepEqual([record.taxMode, record.taxValue, record.tax, record.total], ['percentage', 7.5, 15, 215]);
  assert.equal((await PUT(request({ ...validInvoice, id: invoiceId, taxMode: 'fixed', taxValue: 25, tax: 999 }), ctx)).status, 200);
  assert.deepEqual([record.taxMode, record.taxValue, record.tax, record.total], ['fixed', 25, 25, 325]);
  assert.equal((await POST(request({ ...validInvoice, taxMode: 'percentage', taxValue: 101 }), ctx)).status, 400);
  const override = await POST(request({ ...validInvoice, taxMode: 'fixed', taxValue: 10, tax: 999 }), ctx);
  assert.equal(override.status, 201);
  assert.equal((await override.json()).total, 310);
});

test('invoice list includes the company from the tenant-scoped customer population', async t => {
  mockOrganization(t);
  const saved = { ...validInvoice, _id: invoiceId, customerId: { _id: customerId, name: 'Contact', company: 'Company Ltd' } };
  t.mock.method(Invoice, 'find', query => {
    assert.deepEqual(query, { organizationId });
    return { populate: options => {
      assert.deepEqual(options, { path: 'customerId', select: 'name company', match: { organizationId } });
      return { sort: async order => {
        assert.deepEqual(order, { createdAt: -1 });
        return [saved];
      } };
    } };
  });
  const response = await GET(new Request('http://localhost/test/api/invoices'), ctx);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), [saved]);
});

test('status changes persist an explicit payment confirmation and clear it when changed away from paid', async t => {
  mockOrganization(t);
  t.mock.method(Customer, 'findOne', async () => ({ _id: customerId }));
  const record = {
    _id: invoiceId, status: 'draft',
    set: fields => Object.assign(record, fields),
    save: async () => {},
  };
  t.mock.method(Invoice, 'findOne', async () => record);
  const changed = await PUT(request({ ...validInvoice, id: invoiceId, status: 'paid', paidAt: '2000-01-01', paidSource: 'payment' }), ctx);
  assert.equal(changed.status, 200);
  assert.equal(record.status, 'paid');
  assert.equal(record.paidSource, 'manual');
  assert.ok(record.paidAt instanceof Date);
  const original = record.paidAt;
  assert.equal((await PUT(request({ ...validInvoice, id: invoiceId }), ctx)).status, 200);
  assert.equal(record.paidAt, original);
  assert.equal((await PUT(request({ ...validInvoice, id: invoiceId, status: 'sent' }), ctx)).status, 200);
  assert.equal(record.paidAt, undefined);
  assert.equal(record.paidSource, undefined);
});

test('Payments Received combines saved receipts with manually confirmed invoices for the same tenant', async t => {
  mockOrganization(t);
  const contact = { _id: customerId, name: 'Contact', company: 'Company Ltd' };
  const savedReceipt = { _id: 'payment-id', paymentNumber: 'PAY-001', customerId: contact,
    invoiceId: { _id: invoiceId, invoiceNumber: 'INV-001' }, date: new Date('2026-12-12'), amount: 100, paymentMode: 'cash' };
  const confirmed = { _id: invoiceId, invoiceNumber: 'INV-001', customerId: contact,
    total: 300, paidSource: 'manual', paidAt: new Date('2026-12-16') };
  function chain(rows, expectedPopulations) {
    const query = { select() { return this; }, populate(options) {
      assert.equal(options.match.organizationId, organizationId);
      assert.equal(options.path, expectedPopulations.shift());
      return this;
    }, lean: async () => { assert.equal(expectedPopulations.length, 0); return rows; } };
    return query;
  }
  t.mock.method(Payment, 'find', query => {
    assert.deepEqual(query, { organizationId });
    return chain([savedReceipt], ['customerId', 'invoiceId']);
  });
  t.mock.method(Invoice, 'find', query => {
    assert.deepEqual(query, { organizationId, status: 'paid' });
    return chain([confirmed], ['customerId']);
  });
  const response = await GET_PAYMENT(new Request('http://localhost/test/api/payments'), ctx);
  assert.equal(response.status, 200);
  const rows = await response.json();
  assert.deepEqual(rows.map(row => [row.source, row.amount]), [['invoice_status', 200], ['recorded', 100]]);
  assert.equal(rows[0].customerId.company, 'Company Ltd');
  assert.equal(rows[0].invoiceId.invoiceNumber, 'INV-001');
});

test('recording a partial payment keeps the invoice unpaid until linked receipts cover the total', async t => {
  mockOrganization(t);
  t.mock.method(Customer, 'findOne', async () => ({ _id: customerId }));
  const invoice = { _id: invoiceId, customerId, total: 300, status: 'sent' };
  t.mock.method(Invoice, 'findOne', async query => {
    assert.deepEqual(query, { _id: invoiceId, organizationId });
    return invoice;
  });
  const receipts = [];
  const create = t.mock.method(Payment, 'create', async data => {
    assert.equal(data.organizationId, organizationId);
    receipts.push(data);
    return data;
  });
  t.mock.method(Payment, 'find', query => {
    assert.deepEqual(query, { organizationId, invoiceId });
    return { select: () => ({ lean: async () => receipts }) };
  });
  const update = t.mock.method(Invoice, 'updateOne', async (query, change) => {
    assert.deepEqual(query, { _id: invoiceId, organizationId, status: { $nin: ['paid', 'cancelled'] } });
    assert.equal(change.$set.status, 'paid');
    assert.equal(change.$set.paidSource, 'payment');
    assert.ok(change.$set.paidAt instanceof Date);
  });
  const fields = { paymentNumber: 'PAY-001', customerId, invoiceId, amount: 100, paymentMode: 'cash' };
  assert.equal((await POST_PAYMENT(request({ ...fields, amount: -1 }), ctx)).status, 400);
  assert.equal((await POST_PAYMENT(request({ ...fields, customerId: '507f1f77bcf86cd799439099' }), ctx)).status, 400);
  assert.equal(create.mock.callCount(), 0);
  assert.equal((await POST_PAYMENT(request(fields), ctx)).status, 201);
  assert.equal(update.mock.callCount(), 0);
  assert.equal((await POST_PAYMENT(request({ ...fields, paymentNumber: 'PAY-002', amount: 200 }), ctx)).status, 201);
  assert.equal(update.mock.callCount(), 1);
});

test('subscription dates are saved on create and edit, preserved when omitted and cleared explicitly', async t => {
  mockOrganization(t);
  t.mock.method(Customer, 'findOne', async () => ({ _id: customerId }));
  t.mock.method(Invoice, 'create', async fields => fields);
  const period = { subscriptionStartDate: '2026-12-16', subscriptionEndDate: '2027-12-15' };
  const created = await POST(request({ ...validInvoice, ...period }), ctx);
  assert.equal(created.status, 201);
  const saved = await created.json();
  assert.equal(saved.subscriptionStartDate, '2026-12-16T00:00:00.000Z');
  assert.equal(saved.subscriptionEndDate, '2027-12-15T00:00:00.000Z');
  assert.equal(saved.total, 300);
  const record = { ...saved, _id: invoiceId, status: 'draft',
    set: fields => Object.assign(record, fields), save: async () => {} };
  t.mock.method(Invoice, 'findOne', async query => {
    assert.deepEqual(query, { _id: invoiceId, organizationId });
    return record;
  });
  const update = payload => PUT(request({ ...validInvoice, id: invoiceId, ...payload }), ctx);
  assert.equal((await update({})).status, 200);
  assert.equal(record.subscriptionStartDate.toISOString(), '2026-12-16T00:00:00.000Z');
  assert.equal(record.subscriptionEndDate.toISOString(), '2027-12-15T00:00:00.000Z');
  assert.equal((await update({ subscriptionEndDate: '2026-12-15' })).status, 400);
  assert.equal(record.subscriptionEndDate.toISOString(), '2027-12-15T00:00:00.000Z');
  assert.equal((await update({ subscriptionStartDate: '', subscriptionEndDate: '2027-01-01' })).status, 200);
  assert.equal(record.subscriptionStartDate, undefined);
  assert.equal(record.subscriptionEndDate.toISOString(), '2027-01-01T00:00:00.000Z');
  assert.equal((await update({ subscriptionEndDate: null })).status, 200);
  assert.equal(record.subscriptionEndDate, undefined);
  const without = await POST(request(validInvoice), ctx);
  const withoutDates = await without.json();
  assert.equal(withoutDates.subscriptionStartDate, undefined);
  assert.equal(withoutDates.subscriptionEndDate, undefined);
});

test('historical paid dates can be restored once without changing actual receipts or status', async t => {
  mockOrganization(t);
  let restored;
  const update = t.mock.method(Invoice, 'updateOne', async (query, change) => {
    assert.deepEqual(query, { _id: invoiceId, organizationId, status: 'paid', paidAt: null });
    assert.deepEqual(Object.keys(change.$set), ['paidAt']);
    if (restored) return { matchedCount: 0 };
    restored = change.$set.paidAt;
    assert.ok(restored instanceof Date);
    return { matchedCount: 1 };
  });
  const body = { invoiceId, date: '2020-04-15' };
  for (const invalid of [{ ...body, date: '2020-02-30' }, { ...body, date: '9999-12-31' }, { ...body, invoiceId: 'invalid' }]) {
    assert.equal((await PATCH_PAYMENT(request(invalid), ctx)).status, 400);
  }
  assert.equal(update.mock.callCount(), 0);
  const result = await PATCH_PAYMENT(request({ ...body, organizationId: 'other', status: 'draft', amount: 1 }), ctx);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { date: '2020-04-15T00:00:00.000Z' });
  assert.equal((await PATCH_PAYMENT(request({ ...body, date: '2020-01-01' }), ctx)).status, 409);
  assert.equal(restored.toISOString(), '2020-04-15T00:00:00.000Z');
});
