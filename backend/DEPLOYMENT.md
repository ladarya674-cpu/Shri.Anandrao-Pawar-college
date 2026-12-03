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
- **Implementation:** Backend Node.js SDK with server-side authentication. PostgreSQL stores the Cloudinary public ID and, for new PDFs, the original download filename separately.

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

Before releasing the notice PDF filename change to an existing database:

1. Verify the approved Neon project, branch, and PostgreSQL database against the
   backend deployment target. Confirm a recoverable backup or restore point for
   that target and rehearse the procedure on staging.
2. Apply [`001_notice_original_filename.sql`](migrations/001_notice_original_filename.sql)
   in an explicit transaction with a bounded lock wait, for example by running
   `SET LOCAL lock_timeout = '5s';` before the migration statement. If the lock
   times out or the statement fails, roll back and investigate before retrying.
   The migration adds a nullable column without backfilling rows or touching
   Cloudinary assets. New databases initialized by `backend/db-init.js` already
   have the column.
3. After committing the migration, run the read-only schema preflight from the
   repository root with the existing database configuration for the approved
   target. It must exit with status zero before backend deployment.

   ```sh
   node backend/check-notice-schema.js
   ```

   The command verifies that `notices.original_filename` exists as nullable
   PostgreSQL `text` and does not print connection details. A normal server
   startup runs neither the migration nor the preflight.
4. Deploy the backend only after successful preflight. Verify the API before
   deploying the frontend. For a code rollback, restore the previous release
   and retain the nullable column and any filenames already stored in it.

## Optional direct PDF transfers

`VITE_PDF_API_ORIGIN` is a public Netlify build-time setting for the HTTPS
origin of the matching Render service. Use the origin alone, without an API
path, credentials, query string, or fragment. Local development can use an
HTTP loopback origin. Omit the setting to keep PDF transfers on the relative
`/api` routes through Netlify. The setting affects notice creation with an
attached PDF and notice download links. Login, lists, notice creation without
a PDF, deletions, gallery, and enquiries keep their relative API routes.

On Render, set `FRONTEND_ORIGIN` to the exact approved frontend origin or a
comma-separated list of exact origins, including schemes and any ports. Do not
include trailing slashes or wildcard entries. Browser preflights allow
`Authorization`, `Content-Type`, and `Idempotency-Key`. Protected routes reject
an unexpected Origin and still require valid bearer authentication, including
for clients that send no Origin. The bearer token goes only in the
`Authorization` header. Keep `TRUST_CLOUDFLARE_CLIENT_IP` disabled when the
public Render origin can be reached directly. Settings for an ingress behind a
trusted edge must satisfy the requirements below.

| Render setting | Default | Purpose |
| --- | --- | --- |
| `PDF_UPLOAD_TIMEOUT_MS` | 120000 | Deadline for the notice POST from authenticated multipart receipt through publication response. |
| `PDF_DOWNLOAD_TIMEOUT_MS` | 45000 | Deadline covering the notice lookup, upstream PDF verification, and delivery. |
| `PDF_DOWNLOAD_MAX_BYTES` | 20971520 | Maximum upstream PDF bytes, including when there is no Content-Length. |

Set explicit positive integer values when overriding defaults. Timeout overrides
are capped at 600000 ms and the download cap at 64 MiB. The app admits up to two
notice uploads and two PDF downloads per Render process. Downloads are buffered
within the cap and checked for a PDF header, end marker, and any declared length
before attachment headers are sent. Render sends an exact Content-Length so a
subsequent downstream interruption cannot complete as a shorter attachment.
Budget memory for the upload buffers and both the collected chunks and assembled
download buffers. Check existing PDFs against the cap and end-marker check
before promotion.

The Cloudinary SDK uses a 45-second upload socket inactivity timeout. An HTTP
timeout or disconnect does not guarantee cancellation inside the SDK. The app
stops publication if the deadline passes before the database insert begins and
attempts cleanup for a confirmed upload once it returns. An in-flight insert or
SDK request may already have succeeded. Retry an unchanged draft in the same
admin page to use the same retry key. After reloading the page or changing the
draft, check the notice list before submitting again. The notice ID is stable for
the same key and payload. A competing request can stage its own Cloudinary asset,
but the existing database primary key prevents a second notice from being
created. No extra database column is needed.

### Isolated staging verification

#### Deployment source and Render service

1. Review the release snapshot, including the currently untracked source and
   tests. When authorized, publish that exact snapshot to a dedicated staging
   branch or private staging repository with no production deploy triggers.
   Exclude `.env*`, installed dependencies, build output, and production data
   exports. Record the resulting commit SHA. Render deploys a Git revision and
   cannot pick up this working tree's uncommitted files.
2. Create or reserve a **separate** Netlify project in the dashboard with
   **Add new project → Deploy manually** (or Netlify Drop). Use a staging-only
   project name and hostname. If an initial drag-and-drop is required to reserve
   it, upload a static placeholder with no API routes or app bundle. Record the
   final HTTPS staging Netlify origin before starting Render. Keep this project
   unlinked from the production Git deployment.
3. In Render **New → Web Service**, connect the staging source and select its
   staging branch. Set these options before the first deploy.

   | Setting | Staging value |
   | --- | --- |
   | Name | A new staging-only service, e.g. `sap-college-staging-api` |
   | Runtime | Node |
   | Region | The approved region nearest the staging Neon region |
   | Instance | One instance. Match production's intended compute class for transfer acceptance tests. |
   | Root Directory | `backend` |
   | Build Command | `npm ci` |
   | Start Command | `npm start` (runs `node server.js`) |
   | Pre-Deploy Command | Blank |
   | Health Check Path | Blank, using Render's default TCP probe. Check the staging API separately. |
   | Auto-Deploy | Off. Deploy the reviewed staging SHA manually. |

4. Under **Environment**, enter staging values individually. Do not import a
   production environment group or set secret values in build or start
   commands. Confirm `node --version` in the staging build record. The
   repository and local verification use `24.22.3`; if Render cannot resolve
   that pin, stop and agree on another exact version and repeat verification.
   See [Render Web Services](https://render.com/docs/web-services),
   [Node versions](https://render.com/docs/node-version),
   [build environment settings](https://render.com/docs/environment-variables),
   and [health checks](https://render.com/docs/health-checks).

   | Variable name | Value or source |
   | --- | --- |
   | `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` | New staging admin credentials and an independent random session signing secret. |
   | `FRONTEND_ORIGIN` | Exact staging Netlify HTTPS origin, without a trailing slash. Only add other explicitly approved staging origins. |
   | `DATABASE_URL` | TLS connection string for the staging Neon application role. |
   | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | All three from the same staging Cloudinary product environment. |
   | `NODE_VERSION` | `24.22.3`, matching `.mise.toml`. |
   | `NODE_ENV` | `production` for production-mode middleware. |
   | `SKIP_INSTALL_DEPS` | `true` so Render's implicit dependency install does not duplicate the explicit `npm ci`. |
   | `PORT` | Supplied by Render. Leave unset in custom variables. |
   | `TRUST_CLOUDFLARE_CLIENT_IP` | Leave unset or set `false` for direct public Render ingress. |
   | `PDF_UPLOAD_TIMEOUT_MS`, `PDF_DOWNLOAD_TIMEOUT_MS`, `PDF_DOWNLOAD_MAX_BYTES` | Optional. Start with the defaults above and record any changes with the test results. |

#### Neon and required schema

1. In Neon **Projects → New Project**, create a fresh staging project with a
   staging name and region near Render. Match the approved production
   PostgreSQL major version for parity. Use a staging-only database such as
   `sap_college_staging` in that project. A default branch named `production`
   inside a new Neon project is just a branch label. Verify the **project ID**
   and compute endpoint before running SQL. Use synthetic data. Do not branch
   from the live college project, restore its backup, or run
   `backend/migrate-data.js`. [Neon project setup](https://neon.com/docs/manage/projects)
2. Open **SQL Editor** in the staging project and select the staging branch and
   database. As the staging schema owner, run only the three table DDL
   statements and three index DDL statements from
   [db-init.js](db-init.js), under `public`, in a transaction. No extension or
   extra idempotency table is needed. A blank database gets the filename column
   from that initializer. If reusing an isolated staging database where the
   column is absent, apply
   [001_notice_original_filename.sql](migrations/001_notice_original_filename.sql)
   once using the staging SQL Editor and the bounded lock procedure above.

   | Table | Required columns |
   | --- | --- |
   | `public.notices` | `id UUID PRIMARY KEY`, `title VARCHAR(200) NOT NULL`, `category VARCHAR(50) NOT NULL`, `content TEXT`, `important BOOLEAN NOT NULL DEFAULT false`, `pdf_key TEXT`, `original_filename TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` |
   | `public.enquiries` | `id UUID PRIMARY KEY`, `name VARCHAR(80) NOT NULL`, `email VARCHAR(120) NOT NULL`, `phone VARCHAR(10)`, `subject VARCHAR(255)`, `message VARCHAR(2000) NOT NULL`, `read BOOLEAN NOT NULL DEFAULT false`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` |
   | `public.gallery` | `id UUID PRIMARY KEY`, `title VARCHAR(200) NOT NULL`, `description TEXT`, `image_key TEXT NOT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` |

   Verify `idx_notices_created_at`, `idx_enquiries_created_at`, and
   `idx_gallery_created_at` on `created_at DESC`. Use a separate staging login
   role with `CONNECT` on the database, `USAGE` on `public`,
   `SELECT/INSERT/DELETE` on notices and gallery, and
   `SELECT/INSERT/UPDATE/DELETE` on enquiries. Use the role setup procedure for
   a [limited database role](https://neon.com/docs/manage/database-access).
3. In Neon **Connect**, select the exact staging branch, database, and app role.
   Put the generated TLS connection string directly into staging Render's
   `DATABASE_URL`. Confirm it matches the staging endpoint without printing
   the string. Run `node backend/check-notice-schema.js` from the repository
   root only in a clean shell with a separately verified staging
   `DATABASE_URL` already injected. Alternatively, from the staging SQL Editor
   verify that `public.notices.original_filename` is nullable `text` and
   inspect all three tables and indexes. Neither startup nor the build command
   initializes the schema. [Neon connection setup](https://neon.com/docs/connect/connect-from-any-app)

#### Cloudinary and isolation checks

1. In Cloudinary **Settings → Product environments**, select a dedicated
   staging environment, or have an authorized administrator create one.
   Select that environment before opening **Settings → API Keys**. Use a
   staging-only key pair and cloud name. A folder in the production product
   environment is insufficient. The code uses the same global key prefixes in
   every deployment. [Cloudinary environment-specific credentials](https://cloudinary.com/documentation/developer_onboarding_faq_find_credentials)
2. In the staging product environment's **Security** settings, enable **Allow
   delivery of PDF and ZIP files** if required by the plan. Verify that raw
   public `upload` assets can be delivered and that the account's raw-file size
   and bandwidth limits cover the intended tests. Stage synthetic assets only.
   For the legacy case, create a staging raw PDF with an extensionless public
   ID using an approved staging fixture procedure. Add a synthetic notice row
   with its exact `pdf_key` and `original_filename = NULL`. Skip and flag this
   acceptance case if the staging account cannot provision an extensionless
   raw asset. Never substitute an asset from production.
   [Cloudinary PDF delivery](https://cloudinary.com/documentation/pdf_optimization) ·
   [Cloudinary raw IDs and delivery types](https://cloudinary.com/documentation/upload_parameters)
3. Before publishing the frontend, have an operator compare the Render service
   and branch, Neon project/endpoint/database/role, and Cloudinary cloud name
   and key ownership with the staging resource inventory. Check that no
   production environment group, `.env` file, or inherited `CLOUDINARY_URL` was
   used. Add a uniquely named synthetic notice in the staging SQL Editor.
   Require that marker on a read-only `GET /api/notices` at the staging Render
   origin, and then at the staging Netlify origin after the frontend publish,
   before signing in or running any write. An empty list is insufficient to
   establish the target. On the first staging upload, confirm the row in that
   Neon project and the asset in that staging Cloudinary environment.

#### Netlify build and fallback

**Do not deploy the checked-in `netlify.toml` to staging. Its API rewrite
targets production Render.** The PDF origin changes only file transfers.
Login, notices, enquiries, and fallback PDF requests would still use that
rewrite. For this manual staging project, build from the approved snapshot and
publish only its isolated artifact directory. Supply `VITE_PDF_API_ORIGIN` in
the local build process. A Netlify dashboard variable cannot change an already
built artifact. There are no frontend secrets or other required frontend app
variables. Leave `FIGMA_PUBLIC_URL` unset so the application uses the default
root base path. [Netlify manual deploys](https://docs.netlify.com/deploy/create-deploys/) ·
[Netlify publish-directory rewrites](https://docs.netlify.com/manage/routing/redirects/overview/)

From the repository root in a clean PowerShell session using Node 24.22.3 and
the locked frontend dependencies, replace the example origin with the reviewed
staging Render origin. Run once with `$pdfMode = 'direct'`, then again with
`$pdfMode = 'fallback'` to produce a separate artifact. This only builds files
and does not publish them.

```powershell
$stageApi = 'https://staging-api.example.invalid'
$pdfMode = 'direct'
$productionApi = [regex]::Match(
  (Get-Content -Raw netlify.toml), 'to\s*=\s*"(https://[^/"]+)/api/:splat"'
).Groups[1].Value
$uri = [uri]$stageApi
if (!$productionApi -or !$uri.IsAbsoluteUri -or $uri.Scheme -ne 'https' -or
    $stageApi -cne $uri.GetLeftPart([UriPartial]::Authority) -or
    $uri.UserInfo -or $uri.Host -eq ([uri]$productionApi).Host) {
  throw 'Use the verified staging-only HTTPS origin.'
}
if (Get-ChildItem -Force -File -Filter '.env*' | Where-Object Name -NotLike '*.example') {
  throw 'Use a clean build snapshot without root dotenv files.'
}
Get-ChildItem Env:VITE_* | ForEach-Object { Remove-Item -LiteralPath ('Env:' + $_.Name) }
Remove-Item Env:FIGMA_PUBLIC_URL -ErrorAction SilentlyContinue
if ($pdfMode -eq 'direct') { $env:VITE_PDF_API_ORIGIN = $stageApi }
elseif ($pdfMode -ne 'fallback') { throw 'Choose direct or fallback.' }

$stageArtifact = Join-Path ([IO.Path]::GetTempPath()) ("sap-staging-$pdfMode-" + [guid]::NewGuid())
node node_modules/vite/bin/vite.js build --mode production --outDir $stageArtifact
if ($LASTEXITCODE -ne 0) { throw 'Staging frontend build failed.' }
$rewrite = "/api/* $stageApi/api/:splat 200"
@($rewrite, '/* /index.html 200') | Set-Content -Encoding ascii (Join-Path $stageArtifact '_redirects')
$textFiles = Get-ChildItem -LiteralPath $stageArtifact -Recurse -File |
  Where-Object { $_.Extension -in '.js', '.html', '.css', '.toml' -or $_.Name -eq '_redirects' }
$hasProductionHost = ($textFiles | Select-String -SimpleMatch ([uri]$productionApi).Host -Quiet) -contains $true
if ($hasProductionHost -or
    (Test-Path (Join-Path $stageArtifact 'netlify.toml'))) {
  throw 'Production routing found in the staging artifact.'
}
$hasDirectOrigin = ($textFiles | Where-Object Extension -eq '.js' |
  Select-String -SimpleMatch $stageApi -Quiet) -contains $true
if ($hasDirectOrigin -ne ($pdfMode -eq 'direct')) { throw 'Unexpected PDF origin in the build.' }
Write-Output $stageArtifact
```

In the separate Netlify staging project's **Deploys** page, drag only the
verified artifact folder to the deploy dropzone. Start with the direct artifact.
After the direct tests, publish the fallback artifact to that same staging
project. Verify the marker through Netlify again, then verify that PDF POSTs
and GETs stay on its hostname and still reach staging Render. Confirm the API
returns JSON and deep links such as `/notices` load the SPA. Netlify's documented
26-second rewrite timeout applies to the fallback path.
[Netlify proxy timeout](https://docs.netlify.com/manage/routing/redirects/rewrites-proxies/)

#### Staging acceptance checklist

Use synthetic fixtures and fresh browser tabs. Record the commit SHA, mode,
instance size, fixture sizes and SHA-256 hashes, request host, status, elapsed
time, and peak Render memory. Keep bearer headers, credentials, and unredacted
HAR files out of the test record.

| Test | Expected result |
| --- | --- |
| Exact frontend origin and direct upload | `OPTIONS` permits POST, Authorization, Content-Type and Idempotency-Key. Browser sends multipart POST to staging Render. The notice appears once and ordinary API calls use staging Netlify. |
| Different Origin and expired session | Disallowed preflight and protected requests return 403. An expired bearer returns 401 before multipart parsing. The admin client clears its expired session. |
| Small PDF with Unicode filename | Publish a valid PDF with spaces, accents or Devanagari characters in its filename. Download through the public and admin links. Verify `application/pdf`, attachment disposition with UTF-8 `filename*`, expected filename, byte count, and SHA-256. |
| Exactly 20 MiB and one byte over | Use structurally valid PDFs of 20,971,520 and 20,971,521 bytes. Measure the first on the direct path at normal and throttled speed. The oversized upload should be blocked by the UI and rejected by a direct authenticated multipart test without a new row or asset. Confirm the exact-limit download stays within the configured response cap. |
| Legacy extensionless asset | Open the staged legacy notice with its extensionless key and the `.pdf` alias. Expect the same bytes and fallback filename `notice.pdf`. Confirm new notices use stored keys ending in `.pdf`. |
| Slow connection and cold start | Measure direct and fallback transfers at normal speed and at a recorded throttle, e.g. 5 Mbps upload with latency. Separate Render and Neon cold-start runs from warm runs. A single fast success does not qualify the limit. |
| Upload disconnect, timeout, and retry | Interrupt during browser upload and while waiting for publication. For a lost publish response, retry the unchanged draft in the same page and verify there is at most one row after completion. Check a repeat click, concurrent retries, and cleanup logs. An in-flight Cloudinary upload or insert can still complete. |
| Download deadline, disconnect, and size cap | On isolated staging, temporarily lower the download byte cap below a staged PDF's size and exercise the rejection without attachment headers. Throttle or cancel a download and check for a clear failure or browser interruption. If using an intentionally short staging-only deadline to reproduce a timeout, restore defaults afterward. Compare successful files with their expected hash. |
| Fallback build | With `VITE_PDF_API_ORIGIN` absent, repeat the small, Unicode and legacy cases through staging Netlify. Exercise the 20 MiB case under throttle and record the actual failure mode if the proxy times out or rejects it. Verify retry and error handling. |

Review Render instance memory and egress, Netlify usage, Neon compute/storage,
and Cloudinary storage and delivery credits before repeated load tests.
Free Render services can spin down. Resuming compute can dominate small-file
latency. Separate Cloudinary product environments may require a plan with
multiple environments, so use an approved separate staging account if an
additional environment is unavailable. Neither sharing the production
environment nor using its credentials is a staging substitute. The 20 MiB
limit stays unverified until the intended staging path passes with measurable
headroom. [Render free-instance behavior](https://render.com/docs/free) ·
[Neon plans](https://neon.com/docs/introduction/plans)

### Fallback and rollback

To switch back to the Netlify proxy, unset `VITE_PDF_API_ORIGIN` in the frontend
build configuration and rebuild or publish a verified fallback frontend build.
Keep a backend revision that resolves exact `.pdf` keys and extensionless
legacy keys. Older backends that strip the extension from the public ID can
break downloads for new assets. Keep `original_filename` in the database.
Legacy rows without a recorded name use `notice.pdf`.

---

## Production Deployment Checklist

1. [ ] Confirm Render uses the approved environment and existing database and storage configuration.
2. [ ] If applicable, complete backup, migration, and schema preflight before deploying the backend on Render.
3. [ ] Confirm the checked-in Netlify API rewrite targets the intended Render service.
4. [ ] Deploy the frontend on Netlify if it is part of the release.
5. [ ] Run the read-only production smoke tests below.

## Rate limiting and trusted ingress

Login and enquiry limits are in-memory and per instance. They reset when a process restarts and are independent across replicas. Each limiter keeps at most 10,000 client counters and expires attempts on its configured window. Limited requests receive HTTP 429 with a `Retry-After` value in seconds.

`TRUST_CLOUDFLARE_CLIENT_IP` is disabled by default. Enable it explicitly only in production and only when every ingress path overwrites `CF-Connecting-IP` at a trusted edge and direct access that bypasses that edge is blocked. The limiter uses the validated socket address when trust is disabled or the trusted header is absent or invalid. Behind a proxy this may be the proxy address, so clients may share a limit. The limiter ignores `X-Forwarded-For`.

## Cloudinary orphan reconciliation

Notice and gallery deletes remove the database row first. A successful row deletion still returns `{ "success": true }` when Cloudinary cleanup fails. The backend logs `Cloudinary cleanup pending` with the operation and public ID for follow-up. A database delete failure never triggers asset deletion.

After an upload, the backend attempts cleanup when PostgreSQL definitively rejects the insert with a data or constraint error. For a keyed retry that loses a primary-key race, the backend checks the winning row before removing the losing attempt's asset. Unknown outcomes and unresolved unique errors are logged for reconciliation because a row may reference the asset. A process interruption can leave an unlogged asset.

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
