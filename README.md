# CTRLSEQ

Standalone React website built with Vite.

## Local development

```sh
npm install
npm run dev
```

Create a production build with `npm run build`; Vite writes the static website
to `dist/`.

## Cloudflare Pages

The repository includes a Wrangler configuration for Cloudflare Pages.

- Build command: `npm run build`
- Build output directory: `dist`
- Local preview: `npm run preview`
- Deploy with Wrangler: `npx wrangler pages deploy dist`

The `public/_redirects` file sends direct requests for application routes to
the SPA entry point.

Set `VITE_INTAKE_URL` and `VITE_EMAIL_URL` in the Cloudflare Pages build
environment to configure the pricing CTA and footer email link.
## Payments

See [payment setup and merchant operations](docs/PAYMENTS.md) for PayPal Sandbox
credentials, D1 migrations, webhook notifications, order lookup, and verification.
