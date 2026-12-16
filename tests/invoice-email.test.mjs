import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import nodemailer from 'nodemailer';

// Next resolves extensionless TypeScript imports; mirror this for Node's test runner.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !specifier.endsWith('.ts')) {
        return next(specifier + '.ts', context);
      }
      throw error;
    }
  },
});

const { createInvoicePdf, createSavedInvoicePdf, invoiceFilename } = await import('../src/lib/invoice-pdf.ts');
const { INVOICE_LOGO_DATA_URL } = await import('../src/lib/invoice-logo-data.ts');
const { emailIsConfigured, sendInvoiceEmail } = await import('../src/lib/email.ts');

const invoice = {
  invoiceNumber: 'INV-001',
  customerName: 'Test Customer',
  customerCompany: 'Test Company Ltd',
  date: '2026-12-16',
  dueDate: '2027-01-15',
  items: [{ description: 'Sample service', quantity: 3, rate: 2500, amount: 7500 }],
  subtotal: 7500,
  tax: 0,
  total: 7500,
  status: 'draft',
  notes: 'Thank you.',
};

test('the bundled PDF logo matches the original TechTrends asset exactly', () => {
  const original = readFileSync(new URL('../public/brand/logo-full.png', import.meta.url));
  const bundled = Buffer.from(INVOICE_LOGO_DATA_URL.replace('data:image/png;base64,', ''), 'base64');
  assert.deepEqual(bundled, original);
});

test('the shared PDF generator produces a branded itemized invoice in Node', () => {
  const pdf = Buffer.from(createInvoicePdf(invoice).output('arraybuffer'));
  assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
  assert.ok(pdf.includes('/Subtype /Image'), 'The logo image is embedded in the PDF');
  assert.ok(pdf.includes('/Width 1284'));
  assert.ok(pdf.includes('/Height 359'));
  for (const content of ['INV-001', 'Bill To: Test Company Ltd', 'Sample service', 'NGN 7500.00', '2027-01-15', '9 Bunmitola Adeboye St,', 'Oke-Afa, Isolo', 'Phone: +2348033871450']) {
    assert.ok(pdf.includes(content), `PDF contains ${content}`);
  }
  assert.ok(!pdf.includes('Test Customer'), 'No contact name in the billing entity');
  assert.equal(invoiceFilename('INV/001'), 'Invoice_INV_001.pdf');
});

test('SMTP rejects missing configuration and emails a PDF to the specified recipient when configured', async t => {
  const config = ['EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_USER', 'EMAIL_PASS', 'EMAIL_FROM'];
  const previous = Object.fromEntries(config.map(name => [name, process.env[name]]));
  t.after(() => {
    for (const name of config) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  });
  for (const name of config) delete process.env[name];
  assert.equal(emailIsConfigured(), false);
  await assert.rejects(sendInvoiceEmail('customer@example.invalid', invoice), /not configured/);

  Object.assign(process.env, {
    EMAIL_HOST: 'smtp.example.invalid',
    EMAIL_PORT: '465',
    EMAIL_USER: 'sender@example.invalid',
    EMAIL_PASS: 'test-password',
  });
  assert.equal(emailIsConfigured(), true);
  let accepted = ['customer@example.invalid'];
  const createTransport = t.mock.method(nodemailer, 'createTransport', options => {
    assert.equal(options.secure, true);
    return {
      sendMail: async message => {
        assert.equal(message.to, 'customer@example.invalid');
        assert.equal(message.from.address, 'sender@example.invalid');
        assert.equal(message.attachments[0].filename, 'Invoice_INV-001.pdf');
        assert.equal(message.attachments[0].content.toString('ascii', 0, 5), '%PDF-');
        assert.ok(message.attachments[0].content.includes('/Subtype /Image'), 'Emailed PDF embeds the logo');
        assert.ok(message.attachments[0].content.includes('Bill To: Test Company Ltd'));
        assert.ok(message.attachments[0].content.includes('Phone: +2348033871450'));
        assert.ok(!message.attachments[0].content.includes('Test Customer'));
        assert.match(message.text, /Hello Test Customer,/);
        assert.match(message.text, /INV-001/);
        return { accepted };
      },
    };
  });
  await sendInvoiceEmail('customer@example.invalid', invoice);
  assert.equal(createTransport.mock.callCount(), 1);
  accepted = [];
  await assert.rejects(sendInvoiceEmail('customer@example.invalid', invoice), /did not accept/);
});

test('invoice PDF shows the saved tax percentage and calculated amounts', () => {
  const taxed = { ...invoice, taxMode: 'percentage', taxValue: 7.5, tax: 562.5, total: 8062.5 };
  const pdf = Buffer.from(createInvoicePdf(taxed).output('arraybuffer'));
  assert.ok(pdf.includes('7.5%'));
  assert.ok(pdf.includes('NGN 562.50'));
  assert.ok(pdf.includes('NGN 8062.50'));
});

test('only paid invoices display a PAID stamp in the generated PDF', () => {
  for (const status of ['draft', 'sent', 'overdue', 'cancelled', 'paid']) {
    const pdf = Buffer.from(createInvoicePdf({ ...invoice, status }).output('arraybuffer'));
    assert.equal(pdf.includes('(PAID)'), status === 'paid', `Paid stamp for ${status}`);
    assert.ok(pdf.includes('/Subtype /Image'), 'Branding remains present');
    assert.ok(pdf.includes('NGN 7500.00'), 'Invoice amounts remain present');
  }
});

test('invoice list PDF preview is a PDF blob containing saved customer, logo, tax and paid status', async () => {
  const saved = { ...invoice, _id: 'invoice-id', customerId: { _id: 'customer-id', name: 'Saved Customer', company: 'Saved Company Ltd' },
    taxMode: 'percentage', taxValue: 7.5, tax: 562.5, total: 8062.5, status: 'paid', isRecurring: false,
    subscriptionStartDate: '2026-12-16T00:00:00.000Z', subscriptionEndDate: '2027-12-15T00:00:00.000Z' };
  const doc = createSavedInvoicePdf(saved);
  const preview = doc.output('blob');
  assert.equal(preview.type, 'application/pdf');
  const bytes = Buffer.from(await preview.arrayBuffer());
  assert.deepEqual(bytes, Buffer.from(doc.output('arraybuffer')));
  for (const content of ['Bill To: Saved Company Ltd', '/Subtype /Image', '(PAID)', '7.5%', 'NGN 8062.50', '9 Bunmitola Adeboye St,', 'Oke-Afa, Isolo', 'Phone: +2348033871450', 'Subscription Start Date: 2026-12-16', 'Subscription End Date: 2027-12-15']) {
    assert.ok(bytes.includes(content), `Preview includes ${content}`);
  }
});

test('invoices without a company name never substitute the personal contact name', () => {
  for (const customerCompany of ['', '  ', null, undefined]) {
    const pdf = Buffer.from(createInvoicePdf({ ...invoice, customerCompany })
      .output('arraybuffer'));
    assert.ok(pdf.includes('Bill To: Company name not provided'));
    assert.ok(!pdf.includes('Test Customer'));
  }
});

test('long company names wrap without omitting any words', () => {
  const company = 'International Engineering Infrastructure Procurement and Technology Services Limited';
  const pdf = Buffer.from(createInvoicePdf({ ...invoice, customerCompany: company })
    .output('arraybuffer'));
  assert.ok(pdf.includes('International Engineering Infrastructure'));
  assert.ok(pdf.includes('Technology Services Limited'));
  assert.ok(pdf.includes('Sample service'));
});

test('subscription dates appear only when supplied in the invoice PDF', () => {
  for (const [start, end] of [[undefined, undefined], ['', null], ['2026-12-16', undefined],
    [undefined, new Date('2027-12-15')], ['2026-12-16', '2027-12-15']]) {
    const pdf = Buffer.from(createInvoicePdf({ ...invoice, subscriptionStartDate: start, subscriptionEndDate: end }).output('arraybuffer'));
    assert.equal(pdf.includes('Subscription Start Date: 2026-12-16'), !!start);
    assert.equal(pdf.includes('Subscription End Date: 2027-12-15'), !!end);
    assert.equal(pdf.includes('Subscription Start Date:'), !!start);
    assert.equal(pdf.includes('Subscription End Date:'), !!end);
    assert.ok(pdf.includes('Bill To: Test Company Ltd'));
    assert.ok(pdf.includes('Sample service'));
  }
});
