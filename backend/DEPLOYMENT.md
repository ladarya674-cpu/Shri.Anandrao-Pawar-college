# Production Architecture & Deployment Guide

This document outlines the production architecture, environment configuration, and deployment procedures for the Shri Anandrao Pawar College website.

## Current Architecture

**Frontend:**
- **Framework:** React + Vite
- **Hosting:** Netlify
- **Routing:** Netlify SPA fallback routing configured via `netlify.toml` (`/* /index.html 200`)

**Backend:**
- **Framework:** Node.js + Express
- **Hosting:** Render
- **Port:** Render provides the production `PORT`. The backend binds to it and uses `3001` as its local fallback.

**Database:**
- **Provider:** Neon PostgreSQL
- **Connection:** Standard `DATABASE_URL` string with native CA-verified TLS negotiation.

**Media & Object Storage:**
- **Provider:** Cloudinary
- **Implementation:** Backend Node.js SDK (Server-side authenticated). The backend uploads buffers directly to Cloudinary and stores only the `public_id` in PostgreSQL.

**DNS/Domain:**
- Currently operating on a Netlify subdomain demo.
- Cloudflare DNS will be utilized to connect a custom domain post-client approval.

---

## Environment Variables

### Security Warning
- **NEVER include real secret values in documentation or source control.**
- **The `.env` file must remain local and untracked.**
- **`.env.example` must contain placeholders ONLY.**
- **`DATABASE_URL`, Admin credentials, and `CLOUDINARY_API_SECRET` must remain strictly server-side and never exposed to the frontend.**

### Required Backend Variables

Ensure these are securely configured within your Render dashboard:

```text
ADMIN_USERNAME=your_secure_admin_username
ADMIN_PASSWORD=your_secure_admin_password
ADMIN_SESSION_SECRET=a_long_cryptographically_secure_random_string
FRONTEND_ORIGIN=https://your-netlify-site.netlify.app
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
CLOUDINARY_CLOUD_NAME=your_cloudinary_name
CLOUDINARY_API_KEY=your_cloudinary_key
CLOUDINARY_API_SECRET=your_cloudinary_secret
```

---

## Local Development vs. Production

### Local Development
- **Frontend Server:** Runs via Vite development server on `localhost:8443` (or similar).
- **Backend Server:** Runs locally via `node server.js` and defaults to `localhost:3001` when `PORT` is unset.
- **Proxy:** Vite handles `/api` proxying to `localhost:3001` via `vite.config.ts`.

### Production
- **Frontend Build:** Built to static files via `npm run build` and published to Netlify from the `dist` directory.
- **Backend Hosting:** Deployed to Render.
- **Frontend/API Routing:** The root [netlify.toml](../netlify.toml) rewrites `/api/*` to `https://shri-anandrao-pawar-college.onrender.com/api/:splat`. The API rewrite precedes the SPA fallback to `/index.html`.

---

## Commands

- **Backend Start Command:** `npm start` (Executes `node server.js`)
- **Frontend Build Command:** `npm run build`
- **Netlify Publish Directory:** `dist`

## One-time database initialization and migration

`backend/db-init.js` initializes the schema when provisioning a new database. `backend/migrate-data.js` imports legacy records and may upload legacy media to Cloudinary. Both are one-time operations outside the routine deployment and smoke-test workflows.

Production initialization or migration requires a separate review and explicit approval before execution. The review must confirm the target environment, backups and recovery procedure, and the scope of any database changes or media uploads.

---

## Production Deployment Checklist

1. [ ] Confirm Render uses the approved environment and existing database and storage configuration.
2. [ ] Deploy the backend on Render if it is part of the release.
3. [ ] Confirm the checked-in Netlify API rewrite targets the intended Render service.
4. [ ] Deploy the frontend on Netlify if it is part of the release.
5. [ ] Run the read-only production smoke tests below.

## Rate limiting and trusted ingress

Login and enquiry limits are in-memory and per instance. They reset when a process restarts and are independent across replicas. Each limiter keeps at most 10,000 client counters and expires attempts on its configured window. Limited requests receive HTTP 429 with a `Retry-After` value in seconds.

`TRUST_CLOUDFLARE_CLIENT_IP` is disabled by default. Enable it explicitly only in production and only when every ingress path overwrites `CF-Connecting-IP` at a trusted edge and direct access that bypasses that edge is blocked. The limiter uses the validated socket address when trust is disabled or the trusted header is absent or invalid. Behind a proxy this may be the proxy address, so clients may share a limit. The limiter ignores `X-Forwarded-For`.

## Cloudinary orphan reconciliation

Notice and gallery deletes remove the database row first. A successful row deletion still returns `{ "success": true }` when Cloudinary cleanup fails. The backend logs `Cloudinary cleanup pending` with the operation and public ID for follow-up. A database delete failure never triggers asset deletion.

After an upload, the backend attempts cleanup when PostgreSQL definitively rejects the insert with a data or constraint error, excluding unique violations. An uncertain insert outcome or a unique violation leaves the asset in place for reconciliation because a row may reference it. Failed upload requests or a process interruption can also leave unlogged assets.

For an authorized cleanup:

1. In the correct environment, inventory Cloudinary public IDs under `sap-college/notices/` (resource type `raw`) and `sap-college/gallery/` (resource type `image`). Use pending-cleanup logs to prioritize candidates.
2. Compare those IDs with a read-only export of non-null `notices.pdf_key` and `gallery.image_key` from the corresponding database. Exclude referenced IDs and any asset used by another application or environment. Allow a grace period for in-flight uploads and investigate uncertain requests before treating a missing reference as final.
3. Review candidates individually and recheck references immediately before removing any asset. Delete only approved, confirmed orphans by exact public ID and resource type. Record the outcome and use delivery cache invalidation when appropriate.

## Read-only production smoke tests

- Request `GET /api/notices` and `GET /api/gallery` through Netlify. Expect HTTP 200 and a JSON array. An empty array is valid.
- Hard-refresh a secondary frontend route such as `/gallery` or `/notices` to verify the Netlify SPA fallback.
- If existing public media is available, open a published image or PDF to verify delivery through the existing asset route.

## Production tests that write data

Use staging for tests that create records, upload files, or delete records or assets. Running any of these tests in production requires separate, explicit approval covering the test records, uploads, deletions, and cleanup.

For an approved production test, track the exact test record IDs and Cloudinary public IDs. Verify visibility and media delivery after creation. Delete only the approved test records and confirm Cloudinary cleanup separately by public ID.
