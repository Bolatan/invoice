This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


## Invoice email configuration

The invoice Actions menu supports editing, downloading a PDF, and emailing the
saved invoice PDF to the customer's registered email address. Configure these
server-side variables in `.env.local` for development and in your hosting
provider's environment settings for production:

```dotenv
EMAIL_HOST=smtp.example.com
EMAIL_PORT=587
EMAIL_USER=your-smtp-account@example.com
EMAIL_PASS=your-smtp-password
# Optional: verified sender address (defaults to EMAIL_USER)
EMAIL_FROM=invoices@example.com
```

Use your provider's authenticated SMTP settings. Port 465 uses implicit TLS;
other ports use STARTTLS. Do not commit real credentials. Restart or redeploy
after changing the environment. The Email action reports an error if email
is unavailable or rejected by the SMTP server; a draft is marked Sent only
after the SMTP server accepts the message.

Run the invoice calculation, PDF and mocked SMTP regression tests with Node.js
22.18+ (Node.js 24 recommended):

```bash
node --test tests/*.test.mjs
```

As with the existing tenant APIs, restrict access to trusted authenticated
users at your deployment boundary; a tenant slug alone is not authentication.

## Invoice PDF branding

Both downloaded and emailed invoice PDFs embed the existing TechTrends logo
from `public/brand/logo-full.png`, with no runtime image download. If the
logo is updated, run `node scripts/generate-invoice-logo.mjs` and commit the
generated module together with the new image.

## Editing existing records

Choose **Edit** in the Customers list to update a customer's name, email,
phone, and company. The existing ID, invoice references, and unedited fields
are retained.

Choose **Edit** in the Invoices list and select an invoice status (Draft,
Sent, Paid, Overdue, or Cancelled). New invoices continue to start as Draft.
Marking Paid confirms the remaining balance in Payments Received without
creating or modifying independent receipt records.

## Customer registration troubleshooting

The customer form shows server validation, duplicate-email, and database errors
without clearing unsaved details. The customer list refreshes after successful
creation. Email addresses are trimmed and normalized to lowercase; email
uniqueness is scoped to the organization.

The original single-tenant schema created a global unique `email_1` index.
Mongoose does not remove old indexes when a schema is changed. If a registration
fails specifically because of that legacy constraint (and no customer in the
current organization already has the email), the API now attempts the targeted
index repair and retries registration once. No customer documents are modified.

Use a dedicated invoice application database. If the customers collection is
shared with another application that requires globally unique emails, set
`CUSTOMER_EMAIL_INDEX_AUTO_REPAIR=false` before deploying; do not migrate until
the database has been reviewed.

For databases with restricted index permissions, or to inspect the migration
manually, use Node.js 22.18+ with `MONGODB_URI` set to the **invoice application's
database**:

```bash
node --env-file-if-exists=.env.local scripts/migrate-customer-email-index.mjs
```

After confirming this is the intended database (and not a collection shared
with another application requiring globally unique emails), apply the migration:

```bash
node --env-file-if-exists=.env.local scripts/migrate-customer-email-index.mjs --apply
```

The migration targets only the exact legacy, unfiltered unique `email_1`
index; it creates and verifies a unique `organizationId_1_email_1` index
before removing the obsolete index. It does not delete or change any customer
documents. If the new index cannot be created, the old index remains intact.
It requires MongoDB permissions to inspect, create, and drop the specific
index. Do not run broad index synchronization or remove unrelated indexes.

## Tax settings

The **Taxes** module in the sidebar stores each organization's default
invoice tax. Choose percentage of subtotal or a fixed NGN amount; enter 0
if no tax should apply. Set the rate or amount appropriate for your business.

New invoices prefill this default. The invoice form allows overriding the
calculation type and value and shows the calculated tax and total instantly.
The server derives actual tax from the rounded subtotal (percentage mode)
or fixed amount rather than accepting a supplied grand total. Saved invoices
keep their own calculation type, value and actual tax, so future changes to
the organization default do not change them. Older invoices retain their
saved fixed tax amounts. PDF and email attachments show the applied
percentage when relevant.

Invoice PDFs (both downloaded and emailed) display a green **PAID** stamp
when the saved invoice status is Paid. Other statuses are not stamped.

Click **Preview** in an invoice's Actions column to view its actual PDF
inside the application. The preview uses the same generator as Download PDF
and email attachments, including the logo, taxes and PAID stamp. Browsers
without inline PDF support can download the document from the preview dialog.

All invoice PDFs display the customer's saved company name as **Bill To**,
and the Tech Trends business address (9 Bunmitola Adeboye St, Oke-Afa, Isolo)
and telephone (+2348033871450) beneath the logo. If no company is recorded,
the PDF says “Company name not provided”; edit the customer's company field
to correct it. The individual contact's name remains available for email greetings.

## Payments Received from paid invoices

Mark an invoice Paid to confirm its remaining outstanding balance, dated at
the status change. Payments Received displays this amount as **Marked paid**,
with the invoice number and customer, separate from actual recorded receipts.
Linked receipt amounts reduce the status-confirmed balance, so the same money
is not counted twice. Reverting the invoice status removes its confirmation
but preserves recorded receipts. A status confirmation does not invent a
payment method, reference or receipt number. The dashboard **Payments Received**
card totals every reconciled row in the Payments Received module, including
older and undated payments. Monthly revenue charts and reports still group
dated activity in the appropriate month.

Existing paid invoices with no linked receipts appear as undated status
confirmations. Older paid invoices with partial linked receipts are ambiguous
because older versions prematurely marked them paid; only their actual
receipts are counted until an explicit new Paid confirmation is made.
The date of an old status confirmation is not fabricated or assigned to a
reporting period. Use **Set paid date** on the Payments Received row to enter
the actual historical date if known. This fills the missing date once,
without overwriting an existing paid timestamp or recording a separate receipt. Recording a new linked payment marks the invoice Paid only
when cumulative receipts meet its total.

## Subscription dates

Create or edit an invoice to enter either or both optional Subscription Start
Date and Subscription End Date fields. When both are entered, the end date
must be on or after the start date. Clearing a date removes it from the saved
invoice. Provided dates appear on the preview, downloaded PDF and emailed PDF;
unused dates are omitted. The subscription period is informational and does
not change recurring invoice schedules, totals or payment status.
