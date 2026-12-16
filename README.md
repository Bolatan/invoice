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
