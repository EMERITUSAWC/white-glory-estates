# White Glory: running the site

This is for whoever looks after the live site. It is written to be followed step by step. Anything marked **Not yet done** has not been carried out and tested; the rest was run for real while building.

## 1. Settings (environment variables)

Set these on the server. Never put them in the code or commit them.

| Setting | Needed | What it does |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL address, for example `postgres://user:password@host:5432/white_glory`. |
| `APP_URL` | Yes | The public address, for example `https://whiteglory.example`. If it starts with `https://`, browsers are told to upgrade insecure requests. |
| `APP_SECRET` | Yes in production | A long random string (at least 32 characters). It protects authenticator keys, sign-in challenges and recovery codes. The site refuses to start those features without it in production. |
| `STAFF_2FA` | No | `required`, `optional` or `off`. Without it: `required` in production, `optional` otherwise. |
| `STORAGE_DRIVER` | Yes | `local` (one machine, development only) or `r2` (Cloudflare R2, for the live site). |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BUCKET`, `R2_PRIVATE_BUCKET` | With `r2` | Two buckets: one public (photos), one private (documents). |
| `MEDIA_PUBLIC_BASE_URL` | With `r2` | Address that serves the public bucket. It is added to the security policy for images. |
| `STORAGE_LOCAL_DIR` | No | Folder for `local` storage. Default `./storage`. |
| `PUBLIC_WHATSAPP_NUMBER`, `PUBLIC_CONTACT_EMAIL` | No | Contact buttons. Hidden when not set. |
| `UPLOAD_SCAN` | No | `none` (default), `clamav` or `required`. See SECURITY.md. |
| `CLAMD_HOST`, `CLAMD_PORT`, `CLAMD_TIMEOUT_MS` | With scanning | Where the ClamAV scanner listens. Defaults `127.0.0.1`, `3310`, `20000`. |
| `CSP_MODE` | No | Set `report-only` for a first trial on a new host: the security policy then warns in the browser console instead of blocking. Remove it afterwards. |
| `BACKUP_DIR`, `BACKUP_KEEP` | No | Where backups go (default `./backups`) and how many to keep (default 14). |
| `BACKUP_ENCRYPTION_KEY`, `BACKUP_S3_*` | No | Encrypted off-site copy; see section 4. |

## 2. First deploy

1. Create a PostgreSQL 16 database.
2. Set the settings above.
3. Build: `npm ci && npm run build`.
4. Apply the database changes: `npm run db:migrate`. Run this on every deploy, before starting the new version.
5. Create the first administrator, once: `SUPER_ADMIN_EMAIL=you@example.com SUPER_ADMIN_NAME="Your Name" SUPER_ADMIN_PASSWORD='a long password' npm run db:bootstrap`. This also loads the departments, roles and permissions. It never creates demo accounts.
6. Start: `npm start`.
7. Sign in at `/staff/login`. If `STAFF_2FA` is required you are taken to `/staff/security` to set up your authenticator app first.

### Staging on Render

`render.yaml` in the project root describes the staging setup: one web service and one PostgreSQL 16 database, both on Render's free plans, in Frankfurt. The site checks its own health at `/healthz`.

1. Put the project on GitHub (a private repository).
2. In Render choose New, then Blueprint, pick the repository, and apply.
3. When Render gives the service its address, set `APP_URL` to it and redeploy.
4. Create the first administrator once, from a machine that has the project: copy the database's external connection string from Render into `DATABASE_URL`, then run the `db:bootstrap` command from section 2. Free plans have no shell on the server, which is why this runs from outside.

What the free plans cost you in practice: the site sleeps when idle and wakes slowly, the free database is deleted after 30 days, and uploaded photos and documents are lost on every deploy because the free service has no permanent disk. That is fine for looking at the site and testing, not for real listings. Before real use, move to paid plans and set up Cloudflare R2.

**Not yet done:** nothing has been deployed. The project is not on GitHub yet, and Render shows only four older, unrelated services.

## 3. Adding and removing staff

Open **Team** in the staff menu (needs the manage staff permission, which only Super Administrators have by default).

- **Add a person:** name, email and role. The site makes a temporary password and shows it once. Pass it on in person or by phone. They must choose their own password the first time they sign in, and until they do, every staff page sends them to the change-password page.
- **Change a role:** under "Manage". You cannot change your own role, and you can only give a role whose powers you hold yourself.
- **Suspend, reactivate or deactivate:** suspending ends their sessions at once and can be undone. Deactivating is for people who have left. Nothing is ever deleted, and the audit log keeps the history.
- **Forgot password:** "Give a new temporary password". It ends their sessions, clears a lock and forces a change. It does not bypass two-factor.
- **Lost phone:** "Reset two-factor sign-in" (see section 5).
- **Protections:** you cannot manage someone who holds more powers than you, and the last active Super Administrator cannot be suspended, deactivated or moved to another role. Staff change their own password from Security, then Change your password.

Customers are never shown or managed here.

## 4. Backups and restoring

### What is backed up

`npx tsx scripts/backup.ts` writes one folder, for example `backups/wg-20261207T100000Z`, holding:

- `database.dump`: the whole database in PostgreSQL's custom format.
- `files.tar.gz`: the uploaded photos and documents, only when `STORAGE_DRIVER=local`.
- `manifest.json`: a checksum for each file and a row count for every table.

The row counts and the dump come from the same frozen view of the database, so they always agree. Old backups beyond `BACKUP_KEEP` are removed. Only folders named like `wg-YYYYMMDDTHHMMSSZ` are ever removed.

When files are in Cloudflare R2, the script does not copy them. Protect them in R2 itself: turn on bucket versioning for the private bucket, and keep the lifecycle rule that retains old versions for at least 30 days. **Not yet done** because no R2 account exists yet.

The script needs the PostgreSQL 16 command line tools (`pg_dump`) on the machine that runs it.

### Prove a backup works

A backup nobody has restored is a hope. Run this on every new backup, or at least weekly:

`npx tsx scripts/restore-check.ts backups/wg-20261207T100000Z`

It checks the files against their checksums, restores the database into a temporary scratch database, compares every table's row count with the manifest, then deletes the scratch database. It exits with an error if anything is off. The database login needs permission to create databases; if the live login cannot, set `RESTORE_CHECK_ADMIN_URL` to one that can.

This was run for real on the development database: 31 tables restored with matching counts, and a deliberately damaged copy was caught.

### Restoring for real

1. Stop the site.
2. Make an empty database, or take a fresh backup of the broken one first.
3. `pg_restore --no-owner --no-privileges --dbname=white_glory backups/<folder>/database.dump`
4. For local storage, unpack the files: `tar -xzf backups/<folder>/files.tar.gz -C ./storage`
5. Start the site and check that you can sign in and open a property.

### Where to keep backups: the encrypted off-site copy

Coded, not yet switched on. When `BACKUP_S3_BUCKET` is set, `scripts/backup.ts` also:

1. packs the backup folder, encrypts it with `BACKUP_ENCRYPTION_KEY` (AES-256-GCM, so any change to the file is detected), and
2. uploads it to the bucket as `white-glory/wg-YYYYMMDDTHHMMSSZ.tar.gz.enc`, with a `.sha256` file beside it, then asks the bucket for the stored size and only reports success if it matches.

Nothing goes off site unencrypted: with a bucket and no key, the backup stops before it starts. The script never deletes anything from the bucket. Set an expiry rule on the bucket instead (for example keep 35 days), and turn on object lock or versioning if the provider offers it, so a stolen key on the server cannot wipe the history.

The key: make it once with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`, keep it in a password manager and somewhere offline, and never in the same place as the bucket's keys. Without it no off-site backup can be opened.

To open an off-site backup: download the `.enc` file, then
`BACKUP_ENCRYPTION_KEY=... npx tsx scripts/backup-decrypt.ts wg-20261214T020000Z.tar.gz.enc ./restored`
It refuses a wrong key or a damaged file, checks the files against the manifest, and prints the folder to pass to `restore-check.ts`.

### The nightly schedule

`.github/workflows/backup.yml` runs the backup every night at 02:00 UTC and sends it off site. It is off until the repository variable `BACKUP_ENABLED` is `true` and its secrets are set (listed at the top of the file). It runs on GitHub, not on the Render web service, because that service sleeps when idle on the free plan and its disk is wiped on every redeploy. It needs GitHub Actions working on the account.

Suggested routine: nightly backup (automatic), a weekly restore check of the newest off-site copy, and a monthly look at one restored property.

## 5. Two-factor sign-in

- Staff set it up at `/staff/security`: add the setup key to an authenticator app, type the 6 digit code, and save the 10 recovery codes shown once.
- **Lost phone, has recovery codes:** sign in with a recovery code, then replace the codes on the security page.
- **Lost phone and codes:** a colleague with the "manage staff" permission (only Super Administrators have it by default) opens `/staff/security` and presses Reset next to the person. They are signed out and set it up again. Nobody can reset their own.
- **Everyone is locked out:** on the server run `RESET_EMAIL=person@example.com npx tsx scripts/reset-2fa.ts`. Shell access is the proof of authority. It is recorded in the audit log.
- Five wrong codes in ten minutes stops all guessing for that person for ten minutes.
- There is no QR code, because no QR library is installed and none could be added offline. People type the setup key instead, or tap the link on the phone they will use.

## 6. Rotating secrets

- **`APP_SECRET`:** changing it makes every stored authenticator key and recovery code unreadable. Before changing it, plan to reset two-factor for all staff (`scripts/reset-2fa.ts` per person) and have them set it up again. Do it only if the secret may have leaked.
- **Database password:** change it in the database service, update `DATABASE_URL`, restart.
- **R2 keys:** create a new key pair in Cloudflare, update the settings, restart, then delete the old pair.
- **A staff password:** use Team, then Give a new temporary password. Staff change their own from the Security page.

## 7. If something goes wrong

1. **Suspected break-in:** suspend the affected staff accounts, rotate the database password and R2 keys, take a backup, then read the audit log. Every sign-in, refusal, document view, export and finance change is recorded there and cannot be edited or deleted.
2. **Site down:** check the host's logs, then `DATABASE_URL`, then whether a migration failed.
3. **A mistake in finance records:** records are permanent by design. Void the entry with a reason and enter the correct one. Do not edit the database by hand.
4. **A wrong page is live:** open Website pages, choose the page, and put an earlier version live. Every version is kept.

## 8. Keeping up to date

Next.js publishes security releases monthly. Check at least monthly: `npm outdated`, then `npm audit`, update, run `npx vitest run`, `npx tsc --noEmit`, `npx next build`, then deploy. See SECURITY.md for the state of this check today.

## 9. Messages: email, SMS and WhatsApp

Every message is written to an outbox table first and sent by a separate step, so a slow provider never holds up a page. Nothing reaches a real person until a provider and its keys are set.

What is sent today:
- New website enquiry: an email to the assigned agent (a link to the staff page, no customer details), and a receipt to the customer if they gave an email.
- Enquiry handed to a colleague: an email to that colleague.
- Viewing booked or cancelled: a message to the customer by the route they chose (SMS, WhatsApp or email).
- Owner submission: an email with the reference and tracking code, if the owner gave an email.
- Forgot password (customers and staff): a one-time link valid for one hour, then a "your password was changed" email.

Settings: `EMAIL_PROVIDER` (none, log, resend), `SMS_PROVIDER` (none, log, hubtel, twilio), `WHATSAPP_PROVIDER` (none, log, meta). The keys for each are listed in `.env.example`. A real provider with a missing or malformed key is reported in the server log and nothing is sent, but the site keeps working.

How queued messages leave:
- One server: set `OUTBOX_INTERVAL_SECONDS=60` and the web server sends every minute.
- A scheduler: run `npm run notify:send`, or POST to `/internal/outbox` with `Authorization: Bearer <OUTBOX_SECRET>` (32 characters or more). Without `OUTBOX_SECRET` that address answers 404.

Rules:
- A failed send is retried after 1, 5, 30, 120 and 720 minutes, then marked failed. A timeout is never retried, because the provider may already have it.
- Messages holding a one-time link or code have their text replaced by a removal notice once sent, failed or cancelled.
- Outbox rows are never deleted, and who a message went to and what it said cannot be changed (database triggers).
- "Forgot your password?" links appear only when `EMAIL_PROVIDER` is a real provider.
- WhatsApp only delivers business-started messages through a template that Meta has approved. Create one with a single body variable and put its name in `WHATSAPP_TEMPLATE`.
- Hubtel sender IDs must be registered with Hubtel before use.

Not yet tried against live Resend, Hubtel, Twilio or Meta accounts.


## 10. Invoices and receipts

- On a deal's page in Finance, "Download the invoice (PDF)" gives the client's commission invoice. Its number is the deal's number with INV in front (DEAL-001042 becomes INV-001042), so it never changes.
- Every payment recorded on a deal gets its own receipt number (RCT-001001 and up), given by the database once and never reused. Each payment has a "Receipt (PDF)" link.
- A voided deal or payment still prints, with a red VOID notice, so the record matches what was handed out.
- Only staff whose role may see finance can print them, and every print is written to the audit log.
- Company details at the top come from BUSINESS_ADDRESS, BUSINESS_PHONE, BUSINESS_TIN and BUSINESS_REGISTRATION_NUMBER.
- These are commission invoices only. Before charging VAT or the other levies on them, check with an accountant whether the agency must register for VAT and issue GRA E-VAT invoices; that is not built.

## 11. Saved-search email alerts

- Signed-in customers with a confirmed email can press "Email me new matches" under search results. They can keep up to 10 alerts, see them on their account page, and stop any of them there or by the link in each email.
- Once an hour the server (when `OUTBOX_INTERVAL_SECONDS` is set) or `npm run alerts:send` looks at alerts that have not been checked for about a day, and queues one email per alert listing properties that went live since the last check. The outbox then sends them.
- The button only shows when email sending is set up. Closing an account stops its alerts. Emails never go to an unconfirmed address.
