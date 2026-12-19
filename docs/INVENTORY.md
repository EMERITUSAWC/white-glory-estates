# White Glory Estates and Properties: inventory and upgrade roadmap

Last updated: 14 December 2026. Ratings come from reading the code and DEVELOPMENT_STATUS.md on main (commit 08e4499, 8 December 2026). Nothing here was re-tested on 14 December, because the project's packages are not installed in this build environment yet.

Scoring: Excellent 100, Needs improvement 75, Incomplete 35, Critical 0. Coding done is the average across all parts.

## Branches

- `main`: what the Render staging site runs. Render redeploys on a push to main, and on the free plan a redeploy wipes uploaded photos and documents (STORAGE_DRIVER=local). So main only moves on the owner's yes.
- `develop`: fully tested work is merged here first.

## Inventory

Updated 19 December 2026. The whole stack passed the full test run (424 tests, typecheck, lint, build, drizzle-kit generate) and is merged into `develop`. Parts still waiting on outside keys, accounts or advice stay at Needs improvement.

| # | Part | Rating | Why |
|---|------|--------|-----|
| 1 | Staff sign-in, sessions, roles, 2FA | Excellent | Argon2id, lockout, server-side permission checks, 2FA with recovery codes, all tested |
| 2 | Audit log | Excellent | Append-only, enforced by database triggers |
| 3 | Property records and lifecycle | Excellent | Edit guard against two staff overwriting each other tested |
| 4 | Photos, videos and private documents | Needs improvement | Works locally; Cloudflare R2 and ClamAV never tested for real |
| 5 | Public marketplace and SEO | Excellent | Area map, default share image and French pages tested; pages answered on a test run of the built site |
| 6 | Owner submissions and verification | Excellent | Tracking codes, four recorded checks, two-person approval |
| 7 | Enquiries, CRM and viewings | Excellent | Agent alerts and customer viewing messages tested with test senders |
| 8 | Customer accounts | Excellent | Password reset and email confirmation tested |
| 9 | Finance and analytics | Needs improvement | PDF invoices and numbered receipts tested; VAT needs an accountant's answer |
| 10 | Website and legal pages | Needs improvement | No page is live; privacy and terms need a Ghanaian lawyer |
| 11 | Security hardening | Needs improvement | Turnstile tested, off until keys exist; `npm audit` finds 0 known vulnerabilities in the live packages |
| 12 | Staff admin (Team) | Excellent | Tested with 27 browser checks |
| 13 | Backups | Needs improvement | Encryption and off-site upload tested against a test bucket; needs a real bucket, a key and GitHub Actions |
| 14 | Email, SMS and WhatsApp | Needs improvement | Outbox tested, including a timing fix; off until provider keys exist |
| 15 | Self-service password reset | Excellent | Tested for customers and staff |
| 16 | Languages (i18n) | Needs improvement | Every public page in English and French; staff navigation, sign-in and dashboard too. The other staff screens and the editable About, Contact and legal pages stay English; French needs a native check |
| 17 | Currencies | Excellent | 8 currencies, chosen by APP_CURRENCIES; tested |
| 18 | Time zones | Excellent | One setting for the agency's zone; tested |
| 19 | Swappable SMS and payment providers | Needs improvement | SMS and WhatsApp swappable; no online payments (not needed yet for an agency) |
| 20 | Privacy controls | Needs improvement | Consent wording needs legal review under Act 843 |
| 21 | Map | Excellent | OpenStreetMap area map (no key or fee), shown to about 1 km only; tested |
| 22 | Staging deploy | Needs improvement | Render free plan limits (sleep, 30-day database, uploads wiped on redeploy) |
| 23 | Automatic tests on GitHub | Needs improvement | Workflow written; GitHub Actions blocked by the account billing lock |
| 24 | Design system | Needs improvement | Own White Glory brand tokens, kept on purpose |
| 25 | Tenancies, renewals and rent | Excellent | Who rents what until when, renewals, early ends, ending-soon list, rent received and a rent-due list; tested |
| 26 | Property flyer | Excellent | One-page PDF per live listing (photo, price, facts, how to book) for WhatsApp and print; never shows the street address; tested |
| 27 | Owner listing report | Excellent | One-page PDF for owners: days on the market, enquiries per week and by source, viewings; names nobody; tested |
| 28 | Saved-search email alerts | Excellent | Customers save a search and get one email a day with new matches; one-click stop; tested with test senders, live once email keys exist |
| 29 | Duplicate check on owner submissions | Excellent | Staff see other submissions with the same owner phone, or the same kind of property in the same area, and live listings at a close price; hints only, nothing merged; tested |

Score: 17 Excellent, 12 Needs improvement, 0 Incomplete, 0 Critical = 2,600 of 2,900, about **90% coded**. On 14 December it was about 64%.

## Test run, 19 December 2026

All of the branches from 14 December plus `feat/tenancies` were merged into `develop` after: 424 tests passing on PostgreSQL 16, `tsc --noEmit` clean, lint with 0 errors, `next build` passing, `drizzle-kit generate` finding nothing new, and `npm audit --omit=dev` finding 0 vulnerabilities. The built site was started and its main pages answered, in English and in French (APP_LOCALE=fr-CI).
Fixed during the run: the outbox now compares due times with the database clock (a message queued in the same millisecond could wait one round), the backup prefix refuses `.` and `..`, a type on the owner tracking page, and default values in the hand-written schema snapshots.
Later the same day `feat/flyer`, `feat/owner-report`, `feat/search-alerts` and `feat/duplicates` were merged the same way; the latest full run is 439 tests passing.
`main` (what staging runs) has not moved; merging into main waits for the owner's yes.

## Design system decision

White Glory keeps its own brand (forest green, ivory, champagne gold, Cormorant Garamond and Hanken Grotesk). It is a separate company from Aukhenz, and the Aukhenz tokens load Google Fonts from outside, which the site's security policy and self-hosted fonts are set up to avoid.

## Upgrade roadmap (in order)

1. Run every test on today's branches and fix what fails, then merge into `develop`.
2. Languages: the remaining staff screens (properties, enquiries, finance and team), when a French-speaking office is near. Navigation, sign-in and dashboard are done. A switcher per visitor waits: today the language follows APP_LOCALE for the whole site (for example fr-CI for French), because a per-visitor choice needs every page to read the visitor's cookie, which is safer to add after the test run.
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
