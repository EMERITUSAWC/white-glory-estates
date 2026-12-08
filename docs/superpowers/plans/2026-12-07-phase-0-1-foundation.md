# White Glory Estates: Phase 0 and 1 Implementation Plan

> For agentic workers: implement task by task. Steps use checkbox syntax.

**Goal:** A tested foundation: project scaffold, design system, database, staff identity, departments, roles, permissions and an immutable audit log.

**Architecture:** One Next.js (App Router) TypeScript app. PostgreSQL via Drizzle with SQL migrations. Business rules live in database constraints and server-side services. Permission checks run on the server for every action.

**Tech Stack:** Next.js, React, TypeScript, Tailwind CSS, Drizzle ORM, PostgreSQL 16, Argon2id (`@node-rs/argon2`), Zod, Vitest.

**Spec:** the Build Plan doc "White Glory Estates and Properties: Build Plan" (sections 3 to 5) and the master brief.

## Global Constraints

- Brand: WHITE GLORY ESTATES AND PROPERTIES.
- Palette: deep forest green primary, warm ivory background, charcoal text, restrained champagne gold accent.
- Default currency GHS; display times in Africa/Accra; store UTC.
- Core records are never hard-deleted. Audit log is append-only.
- Secrets only in environment variables. `.env` never committed.
- Server-side authorisation for every mutation.
- UK English in all copy. No em dashes.

## Review Focus

- Login with wrong email and wrong password must take a similar time and give the same message.
- A suspended or deactivated employee's existing session stops working immediately.
- A permission change by a non-super-admin must be refused and logged.
- An attempt to UPDATE or DELETE an audit row must fail at the database.
- Two roles granting overlapping permissions must not duplicate or conflict.

## File Structure

- `src/db/schema/` : one file per domain (`identity.ts`, `audit.ts`), exported from `index.ts`.
- `src/db/client.ts` : Drizzle client from `DATABASE_URL`.
- `src/lib/auth/password.ts` : hash and verify.
- `src/lib/auth/session.ts` : create, read and revoke database sessions.
- `src/lib/rbac/permissions.ts` : permission catalogue and `can()`.
- `src/lib/audit.ts` : `writeAudit()`.
- `src/app/` : pages. `src/styles/tokens.css` : design tokens.
- `drizzle/` : generated SQL migrations. `scripts/` : bootstrap script.

### Task 1: Scaffold and database
- [ ] Create Next.js app files, install packages, start local Postgres, create `white_glory` database.
- [ ] Verify: `npm run typecheck`, `npm run lint`, `npm test` all pass on the empty app.

### Task 2: Design system and logos
- [ ] Tokens in `src/styles/tokens.css`; logo SVGs (full, stacked, mark, favicon) in `public/brand/`.
- [ ] Verify: homepage placeholder renders with tokens; contrast of text on ivory and green at least 4.5:1.

### Task 3: Identity schema and permission catalogue
- [ ] Test first: `can(user, 'property.publish')` is false for Marketing without grant, true for Super Administrator.
- [ ] Tables: `users`, `employees`, `departments`, `roles`, `permissions`, `role_permissions`, `sessions`, `audit_log`.
- [ ] Seed the nine departments and base permissions (view, create, edit, approve, publish, assign, export, archive, manage_users, view_finance).

### Task 4: Authentication
- [ ] Tests first: correct login succeeds; wrong password fails with the generic message; suspended account refused; revoked session rejected.
- [ ] `hashPassword(plain): Promise<string>`, `verifyPassword(hash, plain): Promise<boolean>`, `createSession(userId): Promise<{token: string}>`, `getSession(token)`, `revokeSession(token)`.

### Task 5: Audit log immutability
- [ ] Test first: UPDATE and DELETE on `audit_log` raise an error.
- [ ] `writeAudit(entry): Promise<void>`; database trigger blocks update and delete.

### Task 6: Status file and report
- [ ] `DEVELOPMENT_STATUS.md` lists completed, in progress, outstanding, tests passed and failed, credentials awaited.
