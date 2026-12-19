# White Glory: security

What protects the site, what was checked, and what is still open. Dated 7 December 2026.

## What is in place

- **Sign-in:** Argon2id password hashes. Five wrong passwords lock an account for 15 minutes. Unknown emails and wrong passwords give the same message, and the same timing.
- **Staff two-factor (TOTP, RFC 6238):** works with any authenticator app. Required for staff by default in production. The secret is stored encrypted (AES-256-GCM, key derived from `APP_SECRET`). A code works once. Ten single-use recovery codes are stored only as keyed hashes. No staff page, action or download works for someone who must set it up and has not. A password alone never opens a session for an account that has it on.
- **Permissions:** every action checks a named permission, and refusals are audited. Staff management follows two extra rules: nobody can manage or hand out powers they lack, and the last active Super Administrator can never be removed.
- **Temporary passwords:** shown once, never stored in the audit log, and the person must replace them at first sign-in. Changing your own password needs the current one, is limited to five wrong tries in ten minutes, and ends all other sessions. Customers and staff use separate cookies and a customer session never opens a staff page.
- **Audit log:** append only. The database refuses any change or deletion.
- **Permanent records:** money, website pages and verification records cannot be edited or deleted, only voided or superseded with a reason.
- **Private documents:** never public. Download links last 60 seconds. Photos are re-encoded, which removes hidden data and anything that is not an image.
- **Content Security Policy:** scripts run only with a one-time code made for each request, so injected script is blocked. Frames are limited to YouTube (no-cookie) and Vimeo. The site cannot be framed by another site. Forms can only post to this site. Checked in a real browser: no violations on public pages, the staff console, client forms, the sign-in code step and a playing YouTube video.
- **Other headers:** `Cross-Origin-Opener-Policy: same-origin`, plus the headers set in `next.config.ts`.
- **Upload checks:** only PDF, JPEG and PNG by content (not name), 15 MB limit, and optional virus scanning (below).
- **Abuse limits:** public forms are rate limited per salted hash of the address. The address itself is not kept.
- **Spreadsheet exports** defuse formulas so a cell cannot run commands when opened.

## Virus scanning of documents

`UPLOAD_SCAN=none` (default): no scan. `clamav`: scan with ClamAV (clamd) and keep working if the scanner is unreachable, recording "unavailable" in the audit log. `required`: refuse any file that could not be checked. An infected file is never stored and the attempt is audited.

Tested against a fake scanner that speaks the real clamd protocol (clean, infected, large files, errors, timeouts, scanner down). **Not tested against a real ClamAV**, because none is installed here. Before relying on it, run a real clamd and upload the harmless EICAR test file.

On the live site, run ClamAV as its own small service and set `UPLOAD_SCAN=required`. Until then uploads are checked by type and size only.

## Open items, stated plainly

1. **Dependency audit has not been run.** `npm audit` needs internet access and this build environment has none. Run `npm audit` on a connected machine before launch and fix anything high or critical. What was checked instead, on 7 December 2026: the installed Next.js is 16.5.1. The Next.js security releases of 3 November 2026 name 16.4.5 and 15.5.29 as the patched versions, and the issues listed there concern Cache Components, Edge routes and the image optimiser. This site uses none of those. That is a reading of the advisories, not a scan. Next.js now publishes monthly security releases, so check monthly.
2. **Bot protection (Cloudflare Turnstile) is coded but off.** It covers the enquiry, list-your-property, customer sign-up and both forgot-password forms. It switches on when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set, and only then does the page policy allow `https://challenges.cloudflare.com`. Each answer is checked on the server for the right form; if Cloudflare cannot be reached the form is refused rather than let through. Rate limits and hidden-field checks stay on either way. Not yet tested in a browser.
3. **ClamAV is untested against a real scanner** (above).
4. **Staff passwords have no self-service reset by email**, because no email sending exists yet. A manager issues a temporary password in Team.
5. **Backups are scripted and proven, but not scheduled and not copied off site yet.** See OPERATIONS.md.
6. **No QR code for two-factor setup.** People type a setup key.
7. **A professional review is still needed** for the legal pages and the consent wording (a Ghanaian lawyer) and, before launch, a penetration test by someone independent. This file is the developer's own account, not an independent assessment.
8. **Data Protection Commission registration** and the retention periods need the agency's own facts.
