# White Glory Estates and Properties: inventory and upgrade roadmap

Last updated: 14 December 2026. Ratings come from reading the code and DEVELOPMENT_STATUS.md on main (commit 08e4499, 8 December 2026). Nothing here was re-tested on 14 December, because the project's packages are not installed in this build environment yet.

Scoring: Excellent 100, Needs improvement 75, Incomplete 35, Critical 0. Coding done is the average across all parts.

## Branches

- `main`: what the Render staging site runs. Render redeploys on a push to main, and on the free plan a redeploy wipes uploaded photos and documents (STORAGE_DRIVER=local). So main only moves on the owner's yes.
- `develop`: fully tested work is merged here first.

## Inventory

| # | Part | Rating | Why |
|---|------|--------|-----|
| 1 | Staff sign-in, sessions, roles, 2FA | Excellent | Argon2id, lockout, server-side permission checks, 2FA with recovery codes, all tested |
| 2 | Audit log | Excellent | Append-only, enforced by database triggers |
| 3 | Property records and lifecycle | Needs improvement | 11 statuses with enforced rules; no guard when two staff edit the same property at once |
| 4 | Photos, videos and private documents | Needs improvement | Works locally; Cloudflare R2 and ClamAV never tested for real |
| 5 | Public marketplace and SEO | Needs improvement | Search, property pages, sitemap, structured data; no map, no default share image |
| 6 | Owner submissions and verification | Excellent | Tracking codes, four recorded checks, two-person approval |
| 7 | Enquiries, CRM and viewings | Needs improvement | Works, but nobody is told about a new enquiry (no email, SMS or WhatsApp) |
| 8 | Customer accounts | Needs improvement | No email check and no self-service password reset |
| 9 | Finance and analytics | Needs improvement | Cash record only: no invoices, receipts, VAT or recurring rent |
| 10 | Website and legal pages | Needs improvement | Versioned editor works; no page is live; privacy and terms need a Ghanaian lawyer |
| 11 | Security hardening | Needs improvement | CSP and 2FA done; no Turnstile; `npm audit` never run |
| 12 | Staff admin (Team) | Excellent | Tested with 27 browser checks |
| 13 | Backups | Needs improvement | Script and restore check work; not scheduled, not off site, not encrypted |
| 14 | Email, SMS and WhatsApp notifications | Critical | None exist. Blocks password reset, enquiry alerts and tracking-code emails |
| 15 | Self-service password reset | Incomplete | A manager can issue a temporary password; no reset by email |
| 16 | Languages (i18n) | Incomplete | UK English is written into every page; no message catalogue |
| 17 | Currencies | Incomplete | GHS and USD only, formatting hard-coded in two places |
| 18 | Time zones | Incomplete | Stored in UTC (good); display hard-coded to Africa/Accra in about 15 places |
| 19 | Swappable SMS and payment providers | Incomplete | No provider layer yet |
| 20 | Privacy controls | Needs improvement | Data download and account closing exist; consent wording needs legal review under Act 843 |
| 21 | Map | Incomplete | Not started; needs a maps key |
| 22 | Staging deploy | Needs improvement | On Render free plan: sleeps after 15 minutes idle, database expires 30 days after creation, uploads wiped on redeploy |
| 23 | Automatic tests on GitHub | Incomplete | No workflow; GitHub Actions also blocked by the account billing lock |
| 24 | Design system | Needs improvement | Own White Glory brand tokens, self-hosted fonts. Kept on purpose (see below) |

Score: 4 Excellent, 12 Needs improvement, 7 Incomplete, 1 Critical = 1,545 of 2,400, about **64% coded** against the global-ready standard. Before the global-ready parts (16 to 19, 23) were added to the list, the same build scored about 80%.

## Design system decision

White Glory keeps its own brand (forest green, ivory, champagne gold, Cormorant Garamond and Hanken Grotesk). It is a separate company from Aukhenz, and the Aukhenz tokens load Google Fonts from outside, which the site's security policy and self-hosted fonts are set up to avoid.

## Upgrade roadmap (in order)

1. Locale layer: one place for time zone, language and currency formatting; English first, GHS first. Unblocks every later global step.
2. Notification outbox with swappable providers (log driver now; Resend or SMTP email, Hubtel or Twilio SMS, WhatsApp Cloud API once keys exist).
3. Self-service password reset and email check for customers and staff, on top of 2.
4. New-enquiry and viewing alerts to agents, on top of 2.
5. More currencies (NGN, XOF, KES, ZAR, GBP, EUR) via a migration, still never converting between them.
6. Lost-update guard on property edits.
7. GitHub Actions test workflow (runs once the billing lock is lifted).
8. Default share image and a map (map needs a key).

## Waiting on the owner

- Yes to install the project's own packages (from package-lock.json) in this build environment, so tests can run.
- Whether to make the GitHub repository private. It is public, so the code and render.yaml (which holds the owner's email) are visible to anyone.
- Yes before anything is merged into main, because that redeploys staging.
- Before staging holds real data: a paid Render database, Cloudflare R2, an email sender, the WhatsApp business number, a lawyer's review of the legal pages, Data Protection Commission registration and Real Estate Agency Council licensing.
