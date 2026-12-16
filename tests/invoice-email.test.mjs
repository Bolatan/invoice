import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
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

const { createInvoicePdf, invoiceFilename } = await import('../src/lib/invoice-pdf.ts');
const { emailIsConfigured, sendInvoiceEmail } = await import('../src/lib/email.ts');

const invoice = {
  invoiceNumber: 'INV-001',
  customerName: 'Test Customer',
  date: '2026-12-16',
  dueDate: '2027-01-15',
  items: [{ description: 'Sample service', quantity: 3, rate: 2500, amount: 7500 }],
  subtotal: 7500,
  tax: 0,
  total: 7500,
  notes: 'Thank you.',
};

test('the shared PDF generator produces an itemized invoice in Node', () => {
  const pdf = Buffer.from(createInvoicePdf(invoice).output('arraybuffer'));
  assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
  for (const content of ['INV-001', 'Test Customer', 'Sample service', 'NGN 7500.00', '2027-01-15']) {
    assert.ok(pdf.includes(content), `PDF contains ${content}`);
  }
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
