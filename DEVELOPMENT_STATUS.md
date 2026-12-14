# White Glory Estates and Properties: Development Status

Last updated: 14 December 2026 (global-ready and messaging work on branches, see docs/INVENTORY.md)

## Deployment readiness

Not ready. This is an early build (Phases 0 to 10 of 11, plus the staff admin screen). It runs locally only. Nothing has been deployed and nothing has been bought.

## Completed

- Project set up: Next.js 16 (App Router), React 19, TypeScript, Tailwind 4, PostgreSQL 16, Drizzle migrations.
- Brand and design system: logo set (full, stacked, mark), colour tokens, self-hosted fonts, favicon, a holding home page that works on phones.
- Identity and access:
  - Staff accounts with Argon2id password hashing.
  - Database-backed sessions (12 hours, revocable). Suspending a user ends their access straight away.
  - Login lockout after 5 failures for 15 minutes. One generic error message for every login failure.
  - 9 departments, roles and permissions, checked on the server. Refusals are logged.
  - Role changes are logged with before and after values.
- Audit log: append-only. The database itself blocks edits, deletes and truncation.
- Staff login, dashboard and sign out, working in a real browser (Chrome via Playwright).
- Bootstrap script: creates one super admin only when you supply the email and password. No demo accounts in production.

- Phase 2, property core and lifecycle:
  - Property records with a permanent id, reference number (WG-001001 style, from a database sequence) and web address that can never change.
  - All 11 statuses from the brief with enforced rules: a sale can only become Sold, rent only Rented, lease only Leased; a deal needs a completion date (not in the future) and a responsible agent; withdrawing needs a reason; publishing needs price, region, city and a description.
  - Sold, Rented, Leased and Withdrawn archives with filters (date, location, agent, type, search). Controlled restore, permission-checked.
  - Properties and status history cannot be deleted or edited at the database level. Every status and price change is in the audit log with before and after.
  - Staff screens: property list with tabs and filters, add and edit form (land-specific fields for plots), status panel, history, feature toggle. Pages and actions are permission-checked on the server.

- Phase 3, media and private documents:
  - Photos: upload several at once from the property screen. Each photo is checked by its real contents (not its file name), turned upright, stripped of camera and GPS details, and saved in three web sizes. Cover photo, order, descriptions for screen readers, delete. Limit 40 photos.
  - Videos: YouTube and Vimeo links only (up to 5). Videos are not uploaded to this site.
  - Private documents (title deeds, IDs, plans, search reports): PDF, JPEG, PNG up to 15 MB, kept in separate private storage with no public address. Opening one is permission-checked, written to the audit log with the person's name, and handed out as a download or a link that expires after 60 seconds. Documents are never deleted: removing one hides it and keeps the reason and the file.
  - New permissions document.view and document.upload (Verification, Acquisition; General Management can view). Marketing and Sales cannot see private documents. A permission added in a later release now reaches existing default roles without undoing an administrator's changes.
  - Storage works in two modes: files on this server for development, and Cloudflare R2 for the live site (two buckets, public photos and private documents). The R2 signing code is checked against the worked example in the AWS documentation. It has not yet been run against a real R2 bucket.

- Phase 4, public marketplace and SEO:
  - Public site with header, footer, skip link: home page, search (/properties, /for-sale, /for-rent) and a page for each property. Search is a plain form, so every search has a shareable address and works without scripts.
  - Filters: buy, rent or lease, kind of property, region, text search, price range in cedis or dollars, bedrooms. Sort by newest (featured first) or price. Paged, 12 a page. Invalid values in the address are ignored. Percent and underscore characters in a search are treated as plain text.
  - Visibility: only Available, Reserved and Under offer properties are listed. Sold, Rented and Leased properties keep their page with a clear label and a notice, and appear under "Recently sold and let". Draft, pending, withdrawn, expired and archived properties return a 404 and are not in the sitemap.
  - Public data is read with named columns only, so street address, agent, who created it and deal dates can never reach a public page. A test checks this.
  - Property page: photo gallery (three sizes, keyboard and button controls), video that loads only after a click, facts, features, land details (labelled as stated by the owner, not a legal check), similar properties, WhatsApp and email buttons.
  - SEO: page titles and descriptions, canonical addresses, social share image, structured data (RealEstateListing with price and availability, SoldOut for closed deals), sitemap.xml, robots.txt, and noindex on filtered, sorted and deeper pages so only the plain lists are indexed.
  - A property now needs at least one photo before it can be published.
  - WhatsApp and email buttons use PUBLIC_WHATSAPP_NUMBER and PUBLIC_CONTACT_EMAIL. When these are not set the buttons are hidden. Nothing fake is shown.

- Phase 5, owner submissions and verification:
  - Public form at /list-your-property. An owner gives contact details, the property, a price in mind and consent. Nothing is published. The owner gets a reference (SUB-001001 and up) and a one-time tracking code that is shown once and stored only as a hash.
  - Tracking at /list-your-property/track shows the owner a plain status only. Wrong reference or code gives one generic message. No staff names, notes or decline reasons are ever shown.
  - Bot protection without a third party yet: hidden trap field, a minimum fill time, and rate limits (5 per address per hour, 3 per phone per day, and limits on tracking tries). Cloudflare Turnstile comes in Phase 10.
  - Staff queue at /staff/submissions (Open, each status, All, search) and a detail page with history, notes and moves: contacted, in review, accept, decline (reason required). Accepting creates a draft property with the owner's price and description. The owner's text becomes the draft description, so staff must read and edit it before publishing. Submissions are never deleted, and their history cannot be changed (database triggers).
  - Verification panel on each property (needs verification.view). Four separate facts, each recorded by a named person with a date: documents received, documents reviewed by our team, inspected by our team, independent legal or title check (lawyer, surveyor or registry, with who and when). A decision of approved, rejected or more work needed is recorded separately. Approval needs the facts on record, and the checks cannot be approved by the person who recorded them (a Super Administrator may, and the record says so). A fact recorded after an approval cancels it until it is decided again. A rejected property cannot be published until it is decided again.
  - Public effect: "Checked by our team" appears on cards and the property page only while an approval stands. The page lists only the recorded checks with dates and the kind of checker, never names or notes, and always says it is not a legal opinion. /how-we-verify explains the checks. The platform never says a property is "legally verified".
  - Home page, header and footer now link to the form and to how we check.

- Phase 6, enquiries, CRM and viewings:
  - Every property page now has an enquiry form (name, phone, optional email, preferred contact, message, consent). It works for live properties and for closed deals ("ask about similar properties"). WhatsApp and email buttons stay beside it when the numbers are configured. The visitor gets a reference (ENQ-001001 and up). Same bot protection as the owner form (trap field, minimum fill time) plus rate limits (6 per address per hour, 5 per phone per day).
  - A new website enquiry goes to the property's active agent, otherwise it waits unassigned. If the same phone number asks again about the same property while an enquiry is open, the new message is added to it as "asked again" instead of making a duplicate.
  - Staff pages (need enquiry.view): /staff/enquiries (Open, New, Mine, Unassigned, Closed, All, search, "waiting over 24 hours" flag), a detail page with contact links (call, WhatsApp, email), history, notes, status moves, assignment (needs enquiry.assign), and /staff/enquiries/new to record a phone call, WhatsApp or walk-in (needs enquiry.manage). /staff/appointments lists upcoming, mine and past viewings.
  - Status steps: new, contacted, viewing booked, negotiating, won, lost, spam. Lost needs a reason. Viewing booked happens only by booking a viewing. A closed enquiry can be reopened.
  - Viewings (need appointment.manage): future time within 120 days, 15 minutes to 4 hours, only for properties that are live and not sold or let, and an agent cannot be double-booked (checked under a lock). Staff mark a viewing done, customer did not come, or cancelled (reason needed). Times are Accra time.
  - Dashboard shows new, waiting over 24 hours, nobody handling, mine and viewings today, for roles with enquiry.view.
  - Records are permanent: enquiries and viewings cannot be deleted, their history cannot be changed, and an enquiry's reference, source, property and consent record cannot be rewritten (database triggers). Opening an enquiry is written to the audit log because it shows a customer's contact details.
  - Roles: marketing has no enquiry access. Acquisition can view only. Verification can book viewings but not see the list. Sales, customer relations and property management can manage.
- Phase 7, customer accounts:
  - Public pages: /account/signup, /account/login, /account (my enquiries and saved properties), /account/settings (name and phone, change password, download my data, close my account). All are hidden from search engines and listed as disallowed in robots.txt. The site header shows "Sign in" or "My account".
  - Sign-up needs name, email, password (12 characters or more, typed twice) and a consent tick. Phone is optional. Same trap field and minimum fill time as the other public forms, plus a rate limit.
  - Customers and staff use separate doors and separate cookies (wg_account for customers). A customer password does not work at /staff/login and a staff password does not work at /account/login. Both fail with the same generic message and the wrong-door attempt is audited.
  - Save property: a button on every property page. Signed-out visitors are sent to sign in and brought back. Only publicly visible properties can be saved (up to 100). Saved properties that are later withdrawn disappear from the list with a note.
  - Enquiries sent while signed in are linked to the account (taken from the session, never from the form) and the form is pre-filled. "My enquiries" shows the property, a plain status (Received, We are in touch, Viewing booked, In discussion, Completed, Closed) and any viewings in Accra time. Staff notes, staff names and internal steps are never shown.
  - Download my data gives a JSON copy of the profile, saved properties and enquiries. Changing the password signs out other devices. Closing an account (password plus a tick) erases personal details in place and signs out everywhere.
  - Database triggers: a customer's user, consent record and creation time cannot be rewritten, customer rows cannot be deleted, and an enquiry's customer link cannot be changed.
- Phase 8, finance and analytics:
  - Deals: a closed (sold, rented or leased) property gets one live deal record with client name, value, date, commission (a percentage or a fixed amount) and who shares it. Deal references run DEAL-001001 upward. The Finance page lists closed properties that still have no deal, so none is forgotten. The "value" of a rental is whatever staff enter (for example one year's rent), so the commission basis is their call.
  - Money rules: all amounts are whole pesewas (or cents), never decimals. GH₵ and US$ are kept apart and never converted into each other. Splits are in hundredths of a percent and must add up to exactly 100%. Shares round down to the pesewa, so a pesewa or two of residue stays with the agency.
  - Commission received: payments cannot exceed what is still owed on the deal. Payouts to staff are paid only from commission actually received (share of received money, rounded down, minus what was already paid). Both are checked under a database lock, so two people cannot overpay by clicking at once.
  - Expenses: dated, categorised, optionally tied to a property.
  - Records are permanent. Nothing is deleted or edited. A mistake is voided once, with a reason, and the void is audited (database triggers enforce this). Only finance.manage can record or void; finance.view can read.
  - Month report (per currency): deals closed, commission agreed and received, paid out to staff, expenses, cash left after payouts and expenses, value of deals closed, commission still owed across all months, per-agent table, expenses by category. CSV downloads (deals, payments, payouts, expenses) need report.export, are written to the audit log, and defuse spreadsheet formulas.
  - My commissions: every member of staff sees only their own shares (deal, property, date, share, agreed, earned so far, paid, owed). They never see client names, other people's shares or contact details.
  - Enquiry and listing activity page (enquiry.view or finance.view): enquiries by source and status, win rate, typical time to first reply, listings by status. It counts only what staff and customers recorded. There is no website visit tracking, and the page says so.
- Phase 9, website pages and legal pages:
  - Four editable pages: About us (/about), Contact us (/contact), Privacy policy (/privacy) and Terms of use (/terms). The set is fixed in code, so nobody can create a page that clashes with a real route. Staff edit them at Website pages (needs content.manage).
  - Every save is a new numbered version, kept for good. Saving does not change the website. Putting a version live is a separate step, and any old version can be put back. Take-down is also a step. Pages, versions and the live history cannot be edited or deleted (database triggers), and every save, publish and take-down is in the audit log.
  - A page that is not live returns 404 and has no footer link. Live pages appear in the footer and the sitemap automatically. The contact page also shows the WhatsApp number and email from the environment, only when they are set.
  - Starter text for all four pages describes only what the site really does (for example: no tracking cookies, documents kept in a private vault, account download and closing). Anything the agency must say about itself (address, licence and registration numbers, Data Protection Commission number, retention periods, fees, liability wording) is a [[CONFIRM: ...]] marker. A version with any marker left cannot be put live.
  - Legal pages (privacy, terms) also need the new permission legal.publish (Super Administrator, and General Management on new installs) and the name of the lawyer or reviewer who checked the wording, which is recorded with the publication.
  - Page text uses a small safe format (headings, lists, bold, italic, links). It never produces raw HTML. Links are limited to https, mailto, tel and paths on this site.
- Phase 10, hardening (details in docs/SECURITY.md and docs/OPERATIONS.md):
  - Content Security Policy with a one-time code per request for scripts, frames limited to YouTube (no-cookie) and Vimeo, no framing by other sites. `CSP_MODE=report-only` is available for a first trial on a new host.
  - Staff two-factor sign-in (authenticator app, 6 digit codes) with 10 single-use recovery codes. Required for staff in production by default (`STAFF_2FA`). A staff member who must set it up cannot use any staff page, action or download until they do. A colleague with the manage staff permission can reset someone else. A command-line reset exists as a last resort. Every step is audited. Five wrong codes in ten minutes pauses guessing.
  - Backups: `npm run backup` (database dump taken from one frozen view, files archive when storage is local, checksums and row counts in a manifest, old backups pruned) and `npm run restore-check <folder>` (restores into a scratch database and compares every table's row count).
  - Optional virus scanning of uploaded documents through ClamAV (`UPLOAD_SCAN`). Infected files are refused and audited, and nothing is stored.
  - Handover documents: docs/OPERATIONS.md (settings, deploy, staff, backups, 2FA recovery, secrets, incidents) and docs/SECURITY.md (what protects the site and what is still open).
- Staff admin screen (Team, in the staff menu, needs employee.manage):
  - Add a person (temporary password shown once, forced change at first sign-in), change role and department, suspend, reactivate, deactivate, give a new temporary password, reset two-factor. Staff change their own password at /staff/password.
  - Rules: you cannot manage or hand out powers you lack, you cannot change your own role, customers are never touched, and the last active Super Administrator can never be removed. Everything is audited and no password is ever written to the audit log.

## 14 December 2026: coded on branches, not yet through the full test run

- Locale layer: APP_LOCALE, APP_TIME_ZONE and APP_CURRENCIES; viewing times typed in the agency's zone.
- Outbox for email, SMS and WhatsApp with Resend, Hubtel, Twilio and Meta WhatsApp (all off by default).
- Alerts: agent on a new or reassigned enquiry, customer receipt, viewing booked or cancelled, owner submission receipt with code.
- Forgot password for customers and staff; customers confirm their email.
- 8 currencies; guard against two staff overwriting each other's property edits.
- English and French wording for the public browsing pages.
- GitHub Actions workflow (blocked until the account's GitHub billing lock is lifted).
- New migrations 0018 to 0021 were applied to a real PostgreSQL 16 and their triggers tried by hand. Provider requests and wording catalogues were checked with Node. Vitest, typecheck, lint and build were not run, because the project's packages are not installed in this build environment yet.

## In progress

Staging deploy is prepared but blocked: `render.yaml` and a `/healthz` check are in the project, but the project is not on GitHub yet (no remote exists), so Render has nothing to deploy from. Nothing has been created or bought on Render.

## Outstanding (not started)

Staging deploy on Render (needs the GitHub repository first). Cloudflare Turnstile (needs keys). A staff admin screen. Real ClamAV test. Scheduled and off-site backups.

## Known bugs and gaps

- Finance is a cash record, not accounting. There is no VAT or tax handling, no ledger, no invoices or receipts as PDFs, no refunds or overpayment handling (a wrong entry is voided and re-entered), no recurring rent or management fees, and no email notices. "Left after payouts and expenses" is cash in minus cash out, not profit.
- Commission rates, how splits are shared and the rule that staff are paid only from money received are my defaults. The agency should confirm them. An accountant should review the finance reports before they are relied on for tax.
- There is no page-view or visitor analytics. The activity page counts only recorded enquiries and listings. Visitor tracking would need a privacy-friendly tool and a consent decision.
- The new legal.publish permission is given to the default General Management role only on new installs. On an existing database the role keeps its current grants, so an administrator must add content.manage to it by hand.
- Property edits have no lost-update guard yet: if two staff edit the same property at once, the last save wins (both are in the audit log).
- There is no map yet.
- Enquiries send no email, WhatsApp or SMS. Staff see them on the dashboard and list, and the "waiting over 24 hours" flag is the only reminder. Notifications need an email sender and the WhatsApp business number (not set yet).
- Customers can follow an enquiry online only if they sent it while signed in. Enquiries sent signed out are never matched to an account by phone or email, because that could show one person's enquiry to someone else.
- Customer accounts have no email verification, no password reset and no notifications, because no email sending exists yet. A customer who forgets the password loses the account (they can sign up again with another email). Staff cannot reset customer passwords yet.
- Sign-up says when an email already has an account. That helps real users but lets someone test whether an email is registered. It is limited by a sign-up rate limit (5 per address per hour).
- Closing an account erases the name, phone and email in place and removes saved properties, but keeps enquiry rows as business records (they are permanent by design). The consent and retention wording for accounts needs a Ghanaian lawyer's review under Act 843.
- Every member of staff with enquiry.view sees every enquiry, not only their own. This is a deliberate choice for a small team. It can be narrowed by role later.
- A viewing's note field is free text. Staff are told not to write gate codes, but nothing blocks it.
- The enquiry consent wording needs a Ghanaian lawyer's review, like the owner form.
- The home page has no marketing content beyond the listings. The four website pages exist as drafts and none is live: the agency's own facts (address, licence, registration, hours, fees) must be filled in, and a Ghanaian lawyer must read the privacy and terms pages before they go live. Sign-up, enquiry and owner forms do not yet link to the privacy page. Add the links once it is live.
- The share image is the first property photo. A default image for the home page is not made yet.
- Photo web addresses are unguessable but public. A withdrawn property's photos stay reachable to anyone who already has the address.
- Documents cannot be previewed in the browser, only downloaded. Virus scanning is built but off by default (`UPLOAD_SCAN=none`) and has only been tested against a fake scanner that speaks the real protocol, not a real ClamAV.
- `npm audit` has NOT been run, because this build environment has no internet. Run it on a connected machine before launch. The installed Next.js (16.5.1) is newer than the patched versions named in the November 2026 advisories (16.4.5 and 15.5.29), and the features those advisories concern are not used here, but that is a reading of the advisories, not a scan.
- Bot protection (Cloudflare Turnstile) is not added. It needs Cloudflare keys. Until then the public forms rely on per-address rate limits and hidden-field checks.
- Owner-stated land title type is stored as text only. It is not verification. Verification is the four recorded facts in the Phase 5 panel.
- Owners cannot upload documents or photos through the form yet. Staff collect them by WhatsApp or email and add them to the private vault. Owner uploads should wait until scanning is switched on and tested against a real ClamAV.
- The tracking code cannot be emailed yet because no email sending exists. The owner must keep the code shown on screen. If lost, staff cannot recover it.
- The consent wording and privacy information on the owner form need a Ghanaian lawyer's review, and the privacy policy page is a draft and not live yet. No retention rule is set for declined submissions.
- Publishing is only blocked by a "rejected" decision. A property can still be published with no verification on record, but then it shows no "Checked" mark. This is a policy choice, so staff are not pushed to record checks that did not happen. It can be made stricter with a one-line change.
- A lone Super Administrator can approve their own checks. It is marked on the record.
- Fixed today: the login email box was cleared after a wrong password (React 19 resets form fields after an action). Now it keeps what was typed.
- Backups are scripted and proven locally, but not scheduled, not copied off site and not encrypted by the script. With Cloudflare R2, files are not copied by the script (turn on bucket versioning instead).
- Two-factor setup has no QR code (no QR library could be installed offline). People type the setup key or tap the link.
- No email sending, so there is no self-service password reset. A manager gives a temporary password in Team.
- Two lint warnings about anonymous default exports in config files. Harmless.
- No password reset (staff or customer) and no email sending yet.

## Tests

- Automated: 324 passed, 0 failed across 22 files (access control, login and sessions, audit log immutability, lifecycle rules, property service, archives, restore, no-delete guarantees, photo processing, storage signing, media and document rules, owner submissions, verification, enquiries and viewings, customer accounts, finance, website pages, security policy, authenticator codes, two-factor sign-in, backups, upload scanning, staff management). Typecheck passes, lint has 0 errors (2 harmless warnings), production build passes.
- Browser checks passed: unauthenticated redirect, wrong password message, correct login, sign out, dashboard blocked after sign out, home page at desktop and 390px mobile widths.
- Phase 2 browser walkthrough passed: add, validation keeps typed values, publish, sell (date required), appears in Sold archive and leaves Active, restore, history; sales role cannot add; finance role sees no Add link.
- Phase 3 browser walkthrough passed: three photos at once, bad photo refused, cover and order, descriptions, video link (bad link refused), PDF document saved and opened, disguised file refused, anonymous download refused (401), marketing refused (403) and sees no documents, sales is read-only.
- Phase 4 browser walkthrough passed: home, search, for sale, for rent, recently sold, property page with a gallery and video click, sold property notice, 404 pages, sitemap and robots, no page errors, desktop and 390px mobile screenshots reviewed. Test properties used generated placeholder photos and were removed afterwards.
- Phase 5 browser walkthrough passed: owner form (consent error, resend after a mistake, reference and code shown), tracking with a wrong and a right code, staff queue, a role without approval rights offered only "Owner contacted", accept creating a draft property, document upload, recording three facts, an approval attempt by the person who recorded the checks refused, approval by a second reviewer, public page and card showing only the recorded checks with no names or notes in the page source, desktop and 390px mobile. A bug found and fixed: resending the form within 4 seconds of an error was wrongly treated as a bot. The test property used a placeholder photo record with no real file, so its picture shows as broken. Test data was left in the local development database only.
- Phase 6 browser walkthrough passed: form refused when sent too fast and when consent was missing, enquiry saved with a reference, a sales user saw it, moved it to contacted with a note, a viewing in the past was refused, a viewing was booked, a second viewing 15 minutes later for the same agent was refused, the viewings page listed it, a phone enquiry was recorded against a property, marketing was sent back to the dashboard, an administrator saw the assignment box that sales does not have, desktop and 390px mobile. The same phone asking twice merged into one enquiry. Test enquiries and test staff (sales and marketing logins) were left in the local development database only.
- Phase 7 browser walkthrough passed (19 checks, desktop and 390px mobile): sign-up, sign-in, saved properties, enquiry linked to the account, my enquiries without staff notes, settings, data download, account closing, wrong-door logins refused.
- Phase 8 browser walkthrough passed (desktop, and a sales login at 390px): Finance link by role, closed property listed as needing a deal, splits not adding to 100% refused, 5% of GH₵1,200,000 recorded as GH₵60,000, overpayment refused, payment recorded, payout above entitlement refused, payout recorded, expense recorded, month report figures checked by hand against the records, CSV export, activity page, and a sales login that has no Finance link, is sent back from /staff/finance, gets 403 on export and sees only its own commissions with no client names. Test deals, payments, payouts, expenses and test sold properties (WG-001002 to WG-001005) were left in the local development database only.
- Phase 9 browser walkthrough passed (24 checks): all four pages return 404 until live, a sales login has no Website pages link and is sent back, marketing saved versions (typed text kept, short text refused), previewed and put About live (text, bold, link, footer link and sitemap entry appeared), marketing could edit but not publish a legal page, the owner was refused without a reviewer name and then published with one (version line shown, reviewer in the history), take-down returned 404, and the editor fits a 390px phone. Test versions were left in the local development database (they cannot be deleted) and no page is live.
- Phase 10 browser and command checks passed: no policy violations on public pages, the staff console, forms and a playing YouTube video; plain login still works without 2FA; setup refused a wrong code and accepted a right one; recovery codes shown once; the code step blocks the dashboard until a code is given; a wrong code is refused; a recovery code works once and a reused one is refused; an administrator reset works; with `STAFF_2FA=required` setup is forced before any staff page and the finance export returns 401. A real backup and restore of the development database matched all 31 tables and 513 rows, and a deliberately damaged copy was caught (exit code 1).
- Staff admin browser walkthrough passed (27 checks, desktop and 390px): add, one-time password, duplicate email, forced change with every staff page blocked, wrong, mismatched and weak passwords refused, role change, suspension ending an open session at once, reactivation, new temporary password, no controls on your own row, a sales login with no Team link and sent away. Test staff (Debug and two Kofi Tester accounts) were left in the local development database only.
- Not yet tested: storage against a real R2 bucket, scanning against a real ClamAV, and `npm audit`.

## Credentials and decisions awaited

Needed before a staging deploy (none requested yet): your "yes to Render" to buy hosting; a Cloudflare R2 account for media; an email sender (SMTP or Resend); a Google Maps key; the WhatsApp business number; Sentry. Legal pages need review by a Ghanaian lawyer. Check Data Protection Commission registration (Act 843) and Real Estate Agency Council licensing (Act 1047) before launch.

## Local development

Dev database login in `.env` is for local use only and is gitignored. Run `npm run db:migrate`, then `npm run db:bootstrap` with `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` set.
