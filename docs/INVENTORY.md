# White Glory Estates and Properties: inventory and upgrade roadmap

Last updated: 14 December 2026. Ratings come from reading the code and DEVELOPMENT_STATUS.md on main (commit 08e4499, 8 December 2026). Nothing here was re-tested on 14 December, because the project's packages are not installed in this build environment yet.

Scoring: Excellent 100, Needs improvement 75, Incomplete 35, Critical 0. Coding done is the average across all parts.

## Branches

- `main`: what the Render staging site runs. Render redeploys on a push to main, and on the free plan a redeploy wipes uploaded photos and documents (STORAGE_DRIVER=local). So main only moves on the owner's yes.
- `develop`: fully tested work is merged here first.

## Inventory

Updated 14 December 2026, evening. Work coded today sits on branches and has not been through the full test run yet, so nothing coded today is rated Excellent.

| # | Part | Rating | Why |
|---|------|--------|-----|
| 1 | Staff sign-in, sessions, roles, 2FA | Excellent | Argon2id, lockout, server-side permission checks, 2FA with recovery codes, all tested |
| 2 | Audit log | Excellent | Append-only, enforced by database triggers |
| 3 | Property records and lifecycle | Needs improvement | Edit guard against two staff overwriting each other coded, not yet tested |
| 4 | Photos, videos and private documents | Needs improvement | Works locally; Cloudflare R2 and ClamAV never tested for real |
| 5 | Public marketplace and SEO | Needs improvement | Area map and default share image coded, not yet tested |
| 6 | Owner submissions and verification | Excellent | Tracking codes, four recorded checks, two-person approval |
| 7 | Enquiries, CRM and viewings | Needs improvement | Agent alerts and customer viewing messages coded, not yet tested |
| 8 | Customer accounts | Needs improvement | Password reset and email confirmation coded, not yet tested |
| 9 | Finance and analytics | Needs improvement | PDF invoices and numbered receipts coded, not yet tested; no VAT (needs an accountant's answer) or recurring rent |
| 10 | Website and legal pages | Needs improvement | No page is live; privacy and terms need a Ghanaian lawyer |
| 11 | Security hardening | Needs improvement | Turnstile coded on four public forms, off until keys exist, not yet tested; `npm audit` never run |
| 12 | Staff admin (Team) | Excellent | Tested with 27 browser checks |
| 13 | Backups | Needs improvement | Encrypted off-site copy and nightly schedule coded, not yet tested; needs a bucket, a key and GitHub Actions working |
| 14 | Email, SMS and WhatsApp | Needs improvement | Outbox and four providers coded, off until keys exist; database rules checked on real PostgreSQL; full tests not yet run |
| 15 | Self-service password reset | Needs improvement | Coded for customers and staff, not yet tested |
| 16 | Languages (i18n) | Needs improvement | Every public page in English and French (362 phrases), including property types, statuses, rent periods, check results and the how-we-verify page; staff screens and the editable About, Contact and legal pages stay English; French needs a native check |
| 17 | Currencies | Needs improvement | 8 currencies, chosen by APP_CURRENCIES; not yet tested |
| 18 | Time zones | Needs improvement | One setting for the agency's zone; not yet tested |
| 19 | Swappable SMS and payment providers | Needs improvement | SMS and WhatsApp swappable; no online payments (not needed yet for an agency) |
| 20 | Privacy controls | Needs improvement | Consent wording needs legal review under Act 843 |
| 21 | Map | Needs improvement | OpenStreetMap area map coded (no key or fee), shown to about 1 km only; not yet tested |
| 22 | Staging deploy | Needs improvement | Render free plan limits (sleep, 30-day database, uploads wiped on redeploy) |
| 23 | Automatic tests on GitHub | Needs improvement | Workflow written; GitHub Actions blocked by the account billing lock |
| 24 | Design system | Needs improvement | Own White Glory brand tokens, kept on purpose |

Score: 4 Excellent, 20 Needs improvement, 0 Incomplete, 0 Critical = 1,900 of 2,400, about **79% coded**. Earlier today it was about 64%.

## Branches waiting for the test run

Each branch builds on the one before, so `feat/turnstile` holds all of today's work:
`feat/locale`, `feat/notifications`, `feat/currencies`, `feat/edit-guard`, `feat/email-check`, `feat/ci`, `feat/i18n`, `feat/map`, `feat/documents`, `feat/backups`, `feat/i18n-more`, `feat/turnstile`.
Once the packages are installed: run `npm ci`, the test database, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` and `npx drizzle-kit generate` (must find nothing new), fix what fails, then merge into `develop`.

## Design system decision

White Glory keeps its own brand (forest green, ivory, champagne gold, Cormorant Garamond and Hanken Grotesk). It is a separate company from Aukhenz, and the Aukhenz tokens load Google Fonts from outside, which the site's security policy and self-hosted fonts are set up to avoid.

## Upgrade roadmap (in order)

1. Run every test on today's branches and fix what fails, then merge into `develop`.
2. Languages: staff screens next (the how-we-verify page and status names are done on `feat/i18n-more`). A switcher per visitor waits: today the language follows APP_LOCALE for the whole site (for example fr-CI for French), because a per-visitor choice needs every page to read the visitor's cookie, which is safer to add after the test run.
3. Done on `feat/map`, waiting for the test run: default share image and an OpenStreetMap area map.
4. Done on `feat/documents`, waiting for the test run: invoices and receipts as PDFs in finance.
5. Done on `feat/backups`, waiting for the test run: nightly, encrypted, off-site backups.
6. Done on `feat/turnstile`, waiting for the test run and keys: Cloudflare Turnstile on public forms.

## Waiting on the owner

- Yes to install the project's own packages (from package-lock.json) in this build environment, so tests can run.
- Whether to make the GitHub repository private. It is public, so the code and render.yaml (which holds the owner's email) are visible to anyone.
- Yes before anything is merged into main, because that redeploys staging.
- For off-site backups: a storage bucket in his name (Cloudflare R2 has a free tier), a backup key kept in his password manager, and GitHub Actions working again.
- Cloudflare Turnstile keys for the site's domain (free), to switch on the bot check.
- An accountant's answer on whether the agency must register for VAT and issue GRA E-VAT invoices.
- Before staging holds real data: a paid Render database, Cloudflare R2, an email sender, the WhatsApp business number, a lawyer's review of the legal pages, Data Protection Commission registration and Real Estate Agency Council licensing.
