const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { once } = require("node:events")
const { readFileSync } = require("node:fs")
const { request: httpRequest } = require("node:http")
const path = require("node:path")
const { test } = require("node:test")
const { clientIp, createRateLimiter } = require("./rate-limit")
const { hasPdfFraming, sanitizePdfFilename } = require("./notice-pdf")

const credentials = { username: "test-admin", password: randomUUID() }
const writes = []
const uploads = []
const origin = "https://college.example"

// Replace adapters before the server is loaded. Importing the app skips dotenv and listen.
const adapters = {
  "./db": {
    async query(sql, params) {
      if (params) writes.push({ sql, params })
      return { rows: [] }
    },
  },
  "./cloudinary": {
    async uploadPdf(buffer, key) { uploads.push({ size: buffer.length, key }) },
    async uploadImage(buffer, key) { uploads.push({ size: buffer.length, key }) },
    async deletePdf() {},
    async deleteImage() {},
    getCloudinaryUrl(key, type) { return `https://media.example/${type}/${key}` },
  },
}
for (const [name, adapter] of Object.entries(adapters)) {
  const id = require.resolve(name)
  // Keep stable exports because server.js destructures them on import.
  const exports = Object.fromEntries(
    Object.keys(adapter).map((method) => [method, (...args) => adapter[method](...args)]),
  )
  require.cache[id] = { id, filename: id, loaded: true, exports }
}

Object.assign(process.env, {
  NODE_ENV: "test",
  ADMIN_USERNAME: credentials.username,
  ADMIN_PASSWORD: credentials.password,
  ADMIN_SESSION_SECRET: randomUUID(),
  FRONTEND_ORIGIN: origin,
  PDF_UPLOAD_TIMEOUT_MS: "1000",
  PDF_DOWNLOAD_TIMEOUT_MS: "1000",
  PDF_DOWNLOAD_MAX_BYTES: String(20 * 1024 * 1024),
  DATABASE_URL: "unused-test-adapter",
  CLOUDINARY_CLOUD_NAME: "unused-test-adapter",
  CLOUDINARY_API_KEY: "unused-test-adapter",
  CLOUDINARY_API_SECRET: "unused-test-adapter",
})

const app = require("./server")

test("notice filenames retain readable names and remove unsafe components", () => {
  for (const [input, expected] of [
    ["Semester_5_Exam_TimeTable_2026.pdf", "Semester_5_Exam_TimeTable_2026.pdf"],
    ["Exam timetable.pdf", "Exam timetable.pdf"],
    ["परीक्षा 안내 😀.pdf", "परीक्षा 안내 😀.pdf"],
    ["exam.final.v2.PDF", "exam.final.v2.PDF"],
    ["exam.pdf.pdf", "exam.pdf"],
    ["../../folder\\exam\r\n\u0000:final.pdf", "exam____final.pdf"],
    ["a<b>c|d?e*f\".pdf", "a_b_c_d_e_f_.pdf"],
    ["CON.pdf", "_CON.pdf"],
    [".pdf", "notice.pdf"],
  ]) {
    assert.equal(sanitizePdfFilename(input), expected)
  }
  assert.ok(Buffer.byteLength(sanitizePdfFilename("界".repeat(150) + ".pdf")) <= 255)
})

test("PDF framing requires a valid header and a terminal EOF marker", () => {
  for (const bytes of [
    "%PDF-1.7\n%%EOF",
    "%PDF-1.7\n%%EOF\n",
    "%PDF-1.7\r\n%%EOF\r\n",
    "%PDF-1.7\r%%EOF\r",
    "%PDF-1.7\n%%EOF\0\t\n\f\r ",
    "%PDF-1.7\n%%EOF\nupdated content\n%%EOF\n",
  ]) {
    assert.equal(hasPdfFraming(Buffer.from(bytes)), true, JSON.stringify(bytes))
  }
  for (const bytes of [
    "",
    "%%EOF",
    "%PDF-1.7\npartial body",
    "%PDF-1.7\n%%EOF\nincomplete update",
    "%PDF-1.7\n%%EOF\ntrailing data",
    "%PDF-1.7\n%%EOF\v",
  ]) {
    assert.equal(hasPdfFraming(Buffer.from(bytes)), false, JSON.stringify(bytes))
  }
  assert.equal(hasPdfFraming(null), false)
  assert.equal(hasPdfFraming("%PDF-1.7\n%%EOF"), false)
})

test("client IP validation and safe fallback", () => {
  const req = {
    headers: { "x-forwarded-for": "203.0.113.5" },
    socket: { remoteAddress: "::ffff:127.0.0.1" },
  }
  assert.equal(clientIp(req, true), "127.0.0.1")
  for (const invalid of ["invalid", "192.0.2.1, 192.0.2.2", "fe80::1%eth0"]) {
    req.headers["cf-connecting-ip"] = invalid
    assert.equal(clientIp(req, true), "127.0.0.1")
  }
  req.headers["cf-connecting-ip"] = "192.0.2.1"
  assert.equal(clientIp(req, true), "192.0.2.1")
  req.headers["cf-connecting-ip"] = "2001:0DB8:0000:0:0:0:0:1"
  assert.equal(clientIp(req, true), "2001:db8::1")
  assert.equal(clientIp(req, false), "127.0.0.1")
  assert.equal(clientIp(req), "127.0.0.1")
  assert.equal(clientIp(req, "true"), "127.0.0.1")
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: "invalid" } }, true), "unknown")
})

function mockLimiterClock(t) {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: 0 })
  // The mock timer handle has no unref on some Node versions.
  const mockInterval = globalThis.setInterval
  t.mock.method(globalThis, "setInterval", (...args) => {
    const timer = mockInterval(...args)
    return { unref: () => timer }
  })
}

function countAttempt(limiter, ip) {
  let status = 200
  let retry
  limiter.count({ socket: { remoteAddress: ip } }, {
    setHeader(_name, value) { retry = value },
    status(value) { status = value; return this },
    json() {},
  }, () => {})
  return { status, retry }
}

const clientAddress = (index) => `2001:db8::${index.toString(16)}`

test("capacity evicts the oldest admitted client and isolates counters", (t) => {
  mockLimiterClock(t)
  const limiter = createRateLimiter({
    windowMs: 3000, maxAttempts: 2, message: "Limited", trustCloudflare: false,
  })
  const request = (index) => countAttempt(limiter, clientAddress(index))
  for (let i = 0; i < 10_000; i++) {
    assert.equal(request(i).status, 200)
    assert.equal(request(i).status, 200)
  }

  t.mock.timers.tick(1200)
  for (const index of [10_000, 10_001]) {
    assert.equal(request(index).status, 200)
    assert.equal(request(index).status, 200)
  }
  for (let i = 2; i < 10_000; i++) {
    assert.deepEqual(request(i), { status: 429, retry: 2 })
  }
  assert.deepEqual(request(10_000), { status: 429, retry: 3 })
  assert.deepEqual(request(10_001), { status: 429, retry: 3 })
  assert.equal(request(0).status, 200)
  assert.equal(request(1).status, 200)
})

test("capacity removes expired entries before evicting any active client", (t) => {
  mockLimiterClock(t)
  const limiter = createRateLimiter({
    windowMs: 1000, maxAttempts: 2, message: "Limited", trustCloudflare: false,
  })
  const request = (index) => countAttempt(limiter, clientAddress(index))
  assert.equal(request(0).status, 200)
  assert.equal(request(1).status, 200)
  t.mock.timers.tick(500)
  for (let i = 2; i < 10_000; i++) assert.equal(request(i).status, 200)
  // A second admitted request keeps this client's entry active past the first expiry.
  assert.equal(request(0).status, 200)
  t.mock.timers.tick(500)
  assert.equal(request(10_000).status, 200)
  assert.equal(request(2).status, 200)
  assert.deepEqual(request(2), { status: 429, retry: 1 })
  assert.equal(request(0).status, 200)
  assert.deepEqual(request(0), { status: 429, retry: 1 })
})

test("login limiter reset clears only the matching client's attempts", () => {
  const limiter = createRateLimiter({
    windowMs: 15 * 60 * 1000, maxAttempts: 10, message: "Limited", trustCloudflare: false,
  })
  const first = "192.0.2.1"
  const second = "192.0.2.2"
  for (let i = 0; i < 9; i++) {
    assert.equal(countAttempt(limiter, first).status, 200)
    assert.equal(countAttempt(limiter, second).status, 200)
  }
  assert.equal(countAttempt(limiter, first).status, 200)
  limiter.reset({ socket: { remoteAddress: first } })
  for (let i = 0; i < 10; i++) assert.equal(countAttempt(limiter, first).status, 200)
  assert.equal(countAttempt(limiter, first).status, 429)
  assert.equal(countAttempt(limiter, second).status, 200)
  assert.equal(countAttempt(limiter, second).status, 429)
})

test("HTTP API security and compatibility with isolated adapters", async (t) => {
  const server = app.listen(0, "127.0.0.1")
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  await once(server, "listening")
  const base = `http://127.0.0.1:${server.address().port}/api`
  const localFetch = fetch
  const request = (route, options) => localFetch(base + route, options)
  const post = (route, body, headers = {}) => request(route, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
  const login = "/admin/login"
  let authorization

  await t.test("admin session, protected routes and public reads", async () => {
    assert.equal((await post(login, {})).status, 401)
    const response = await post(login, credentials, { origin })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("cache-control"), "no-store")
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    assert.equal(response.headers.get("x-content-type-options"), "nosniff")
    const { token, expiresIn } = await response.json()
    assert.equal(expiresIn, 8 * 60 * 60 * 1000)
    authorization = `Bearer ${token}`
    assert.deepEqual(await (await request("/enquiries", { headers: { authorization } })).json(), [])
    for (const route of ["/notices", "/gallery"]) {
      assert.deepEqual(await (await request(route)).json(), [])
      assert.equal((await post(route, {})).status, 401)
      assert.equal((await request(route + "/invalid", { method: "DELETE" })).status, 401)
    }
    for (const [route, method] of [
      ["/enquiries", "GET"], ["/enquiries/invalid/read", "PATCH"], ["/enquiries/invalid", "DELETE"],
    ]) {
      assert.equal((await request(route, { method })).status, 401)
    }
    const modified = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A")
    for (const invalid of [modified, token + ".extra", token + " extra"]) {
      const result = await request("/enquiries", { headers: { authorization: `Bearer ${invalid}` } })
      assert.equal(result.status, 401)
    }
    const originalNow = Date.now
    Date.now = () => originalNow() + expiresIn
    try {
      assert.equal((await request("/enquiries", { headers: { authorization } })).status, 401)
    } finally {
      Date.now = originalNow
    }
  })

  await t.test("invalid logins count and forwarding headers are ignored locally", async () => {
    const malformed = await post(login, "{")
    assert.equal(malformed.status, 400)
    assert.deepEqual(await malformed.json(), { error: "Invalid request body." })
    for (let i = 1; i <= 9; i++) {
      const response = await post(login, {}, {
        "x-forwarded-for": `192.0.2.${i}`,
        "cf-connecting-ip": `192.0.2.${i}`,
      })
      assert.equal(response.status, 401)
    }
    const blocked = await post(login, credentials)
    assert.equal(blocked.status, 429)
    assert.ok(+blocked.headers.get("retry-after") > 0 && +blocked.headers.get("retry-after") <= 900)
  })

  await t.test("direct notice CORS preflight and bearer checks precede multipart parsing", async () => {
    const preflight = {
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization,idempotency-key,content-type",
    }
    const allowed = await request("/notices", { method: "OPTIONS", headers: { ...preflight, origin } })
    assert.equal(allowed.status, 204)
    assert.equal(allowed.headers.get("access-control-allow-origin"), origin)
    assert.match(allowed.headers.get("access-control-allow-methods"), /POST/)
    assert.match(allowed.headers.get("access-control-allow-headers"), /Idempotency-Key/i)
    const foreign = "https://foreign.example"
    const blocked = await request("/notices", { method: "OPTIONS", headers: { ...preflight, origin: foreign } })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.headers.get("access-control-allow-origin"), null)
    const malformed = (headers) => request("/notices", {
      method: "POST", headers: { "content-type": "multipart/form-data", ...headers }, body: "missing boundary",
    })
    assert.equal((await malformed({ origin: foreign, authorization })).status, 403)
    assert.equal((await malformed({ origin })).status, 401)
    assert.equal((await malformed({ origin, authorization })).status, 400)
  })

  function pdfForm() {
    const body = new FormData()
    body.set("title", "PDF transfer fixture")
    body.set("category", "General")
    body.set("pdf", new Blob(["%PDF-1.7\n%%EOF\n"], { type: "application/pdf" }), "fixture.pdf")
    return body
  }

  function publish(key, signal) {
    return request("/notices", {
      method: "POST", headers: { origin, authorization, "Idempotency-Key": key }, body: pdfForm(), signal,
    })
  }

  await t.test("incomplete PDF uploads never reach storage and release capacity", async t => {
    const upload = t.mock.method(adapters["./cloudinary"], "uploadPdf", async () => {})
    const remove = t.mock.method(adapters["./cloudinary"], "deletePdf", async () => {})
    const query = t.mock.method(adapters["./db"], "query", async () => ({ rows: [] }))
    const keyedHeaders = { origin, authorization, "Idempotency-Key": randomUUID() }

    // Repeat each path so leaking either kind of request would exhaust both slots.
    for (const headers of [keyedHeaders, keyedHeaders, { origin, authorization }, { origin, authorization }]) {
      const body = pdfForm()
      body.set("pdf", new Blob(["%PDF-1.7\npartial body"], { type: "application/pdf" }), "incomplete.pdf")
      const response = await request("/notices", { method: "POST", headers, body })
      assert.equal(response.status, 400)
      assert.deepEqual(await response.json(), { error: "Uploaded file is not a complete PDF." })
      assert.equal(upload.mock.callCount(), 0)
      assert.equal(remove.mock.callCount(), 0)
      assert.equal(query.mock.callCount(), 0)
    }

    const valid = await request("/notices", {
      method: "POST", headers: { origin, authorization }, body: pdfForm(),
    })
    assert.equal(valid.status, 201)
    assert.equal(upload.mock.callCount(), 1)
    assert.equal(remove.mock.callCount(), 0)
    assert.equal(query.mock.callCount(), 1)
    assert.match(query.mock.calls[0].arguments[0], /INSERT INTO notices/)
  })

  await t.test("concurrent and completed PDF retries publish one notice", async t => {
    const started = Promise.withResolvers()
    const finish = Promise.withResolvers()
    let stored
    const upload = t.mock.method(adapters["./cloudinary"], "uploadPdf", async (_bytes, key) => {
      assert.match(key, /\.pdf$/)
      started.resolve()
      await finish.promise
    })
    const write = t.mock.method(adapters["./db"], "query", async (sql, params) => {
      if (sql.includes("INSERT INTO notices")) {
        const [id, title, category, content, important, pdf_key, created_at, original_filename] = params
        stored = { id, title, category, content, important, pdf_key, created_at, original_filename }
      }
      return { rows: stored?.id === params[0] ? [stored] : [] }
    })
    const key = randomUUID()
    const first = publish(key)
    try {
      await started.promise
      assert.equal((await publish(key)).status, 409)
    } finally {
      finish.resolve()
    }
    const created = await first
    const retry = await publish(key)
    assert.equal(created.status, 201)
    assert.equal(retry.status, 200)
    assert.deepEqual(await retry.json(), await created.json())
    assert.equal(upload.mock.callCount(), 1)
    assert.equal(write.mock.calls.filter(call => call.arguments[0].includes("INSERT INTO notices")).length, 1)
  })

  await t.test("PDF upload deadline and concurrency prevent late publication", async t => {
    const started = Promise.withResolvers()
    const finish = Promise.withResolvers()
    let count = 0
    t.mock.method(adapters["./cloudinary"], "uploadPdf", async () => {
      if (++count === 2) started.resolve()
      await finish.promise
    })
    const db = t.mock.method(adapters["./db"], "query", async () => ({ rows: [] }))
    const cleaned = Promise.withResolvers()
    const keys = new Set()
    t.mock.method(adapters["./cloudinary"], "deletePdf", async key => {
      keys.add(key)
      if (keys.size === 2) cleaned.resolve()
    })
    const first = publish(randomUUID())
    const second = publish(randomUUID())
    try {
      await started.promise
      assert.equal((await publish(randomUUID())).status, 503)
      assert.equal((await first).status, 504)
      assert.equal((await second).status, 504)
    } finally {
      finish.resolve()
    }
    await cleaned.promise
    assert.equal(db.mock.calls.some(call => call.arguments[0].includes("INSERT INTO notices")), false)
  })

  await t.test("the upload deadline also covers a stalled multipart request body", async () => {
    const upload = httpRequest(base + "/notices", {
      method: "POST",
      headers: { authorization, "Content-Type": "multipart/form-data; boundary=fixture" },
      signal: AbortSignal.timeout(5000),
    })
    const response = once(upload, "response")
    upload.write("--fixture\r\n")
    try {
      const [result] = await response
      assert.equal(result.statusCode, 504)
      assert.equal(result.headers.connection, "close")
      result.resume()
      await once(result, "end")
    } finally {
      upload.destroy()
    }
  })

  await t.test("client disconnect stops PDF publication before the database insert", async t => {
    const controller = new AbortController()
    const started = Promise.withResolvers()
    const finish = Promise.withResolvers()
    const cleaned = Promise.withResolvers()
    t.mock.method(adapters["./cloudinary"], "uploadPdf", async () => {
      started.resolve()
      await finish.promise
    })
    t.mock.method(adapters["./cloudinary"], "deletePdf", async () => cleaned.resolve())
    const db = t.mock.method(adapters["./db"], "query", async () => ({ rows: [] }))
    const closed = once(server, "request").then(([, res]) => once(res, "close"))
    const publishing = assert.rejects(publish(randomUUID(), controller.signal), { name: "AbortError" })
    try {
      await started.promise
      controller.abort()
      await Promise.all([publishing, closed])
    } finally {
      finish.resolve()
    }
    await cleaned.promise
    assert.equal(db.mock.calls.some(call => call.arguments[0].includes("INSERT INTO notices")), false)
  })

  await t.test("keyed insert rejection cleans only the failed attempt's asset", async t => {
    const remove = t.mock.method(adapters["./cloudinary"], "deletePdf", async () => {})
    const upload = t.mock.method(adapters["./cloudinary"], "uploadPdf", async () => {})
    t.mock.method(console, "error", () => {})
    t.mock.method(adapters["./db"], "query", async sql => {
      if (sql.includes("INSERT INTO notices")) throw Object.assign(new Error("fixture"), { code: "23514" })
      return { rows: [] }
    })
    assert.equal((await publish(randomUUID())).status, 503)
    assert.equal(remove.mock.callCount(), 1)
    assert.equal(remove.mock.calls[0].arguments[0], upload.mock.calls[0].arguments[1])
  })

  await t.test("a competing PDF publish replays the winning row and leaves its asset intact", async t => {
    const winner = `sap-college/notices/${randomUUID()}.pdf`
    const remove = t.mock.method(adapters["./cloudinary"], "deletePdf", async () => {})
    const upload = t.mock.method(adapters["./cloudinary"], "uploadPdf", async () => {})
    t.mock.method(console, "error", () => {})
    let published
    t.mock.method(adapters["./db"], "query", async (sql, [id]) => {
      if (sql.includes("INSERT INTO notices")) {
        published = { id, pdf_key: winner, original_filename: "fixture.pdf" }
        throw Object.assign(new Error("fixture"), { code: "23505" })
      }
      return { rows: published ? [published] : [] }
    })
    const result = await publish(randomUUID())
    assert.equal(result.status, 200)
    assert.equal((await result.json()).filename, winner.split("/").at(-1))
    assert.equal(remove.mock.callCount(), 1)
    assert.equal(remove.mock.calls[0].arguments[0], upload.mock.calls[0].arguments[1])
    assert.notEqual(remove.mock.calls[0].arguments[0], winner)
  })

  await t.test("notice upload and public downloads preserve filenames and PDF bytes", async (t) => {
    const pdf = readFileSync(path.join(__dirname, "uploads", "e8622978-8745-4aea-9031-218dfa4b58fa-smlds_pr_front_page_2026_27.pdf"))
    const db = adapters["./db"]
    const media = adapters["./cloudinary"]
    const stored = []
    t.mock.method(db, "query", async (sql, params) => {
      if (sql.includes("INSERT INTO notices")) {
        const [id, title, category, content, important, pdf_key, created_at, original_filename] = params
        stored.push({ id, title, category, content, important, pdf_key, created_at, original_filename })
        return { rows: [] }
      }
      if (sql.includes("WHERE pdf_key IN")) {
        return { rows: params.map(key => stored.find(row => row.pdf_key === key)).filter(Boolean).slice(0, 1) }
      }
      return { rows: params ? stored.filter(row => row.id === params[0]) : stored }
    })
    const upload = t.mock.method(media, "uploadPdf", async (bytes, key) => {
      assert.deepEqual(bytes, pdf)
      assert.match(key, /^sap-college\/notices\/[\da-f-]{36}\.pdf$/)
    })
    let upstreamStatus = 200
    let upstreamBytes = pdf
    let pauseUpstream
    let reachedPause
    const upstream = t.mock.method(globalThis, "fetch", async (url, options) => {
      assert.match(url, /^https:\/\/media\.example\/raw\/sap-college\/notices\//)
      assert.equal(options.redirect, "error")
      let offset = 0
      return new Response(new ReadableStream({
        async pull(controller) {
          if (offset >= 64 * 1024 && pauseUpstream) {
            reachedPause.resolve()
            await pauseUpstream
          }
          if (offset === upstreamBytes.length) return controller.close()
          const end = Math.min(offset + (offset === 0 ? 3 : 64 * 1024), upstreamBytes.length)
          controller.enqueue(upstreamBytes.subarray(offset, end))
          offset = end
        },
      }), { status: upstreamStatus, headers: { "Content-Type": "application/octet-stream" } })
    })

    const names = ["Semester_5_Exam_TimeTable_2026.pdf", "Exam final.v2.pdf", "परीक्षा 안내 😀.PDF"]
    for (const name of names) {
      const body = new FormData()
      body.set("title", "Exam notice")
      body.set("category", "Examination")
      body.set("pdf", new Blob([pdf], { type: "application/pdf" }), name)
      const created = await request("/notices", { method: "POST", headers: { authorization }, body })
      assert.equal(created.status, 201)
      const notice = await created.json()
      assert.equal(notice.originalName, name)
      assert.notEqual(notice.filename, name)
      assert.equal(notice.filename, `${notice.id}.pdf`)
      assert.equal(stored.at(-1).pdf_key, upload.mock.calls.at(-1).arguments[1])
      assert.equal(stored.at(-1).original_filename, name)
      assert.equal((await (await request(`/notices/${notice.id}`)).json()).originalName, name)
      const download = await request(`/uploads/${notice.filename}`)
      assert.equal(download.status, 200)
      assert.equal(upstream.mock.calls.at(-1).arguments[0], `https://media.example/raw/${stored.at(-1).pdf_key}`)
      assert.equal(download.headers.get("content-type"), "application/pdf")
      assert.equal(download.headers.get("content-length"), String(pdf.length))
      const disposition = download.headers.get("content-disposition")
      assert.match(disposition, /^attachment; filename="[ -~]+"; filename\*=UTF-8''/)
      assert.equal(decodeURIComponent(disposition.split("UTF-8''")[1]), name)
      if (/^[\x20-\x7e]+$/.test(name)) assert.ok(disposition.startsWith(`attachment; filename="${name}";`))
      assert.deepEqual(Buffer.from(await download.arrayBuffer()), pdf)
    }
    assert.equal(upload.mock.callCount(), names.length)
    assert.deepEqual((await (await request("/notices")).json()).map(row => row.originalName), names)

    stored.push({ pdf_key: "sap-college/notices/legacy-key", original_filename: null })
    assert.equal((await request("/uploads/legacy-key")).status, 200)
    const legacy = await request("/uploads/legacy-key.pdf")
    assert.equal(legacy.status, 200)
    assert.match(legacy.headers.get("content-disposition"), /filename="notice\.pdf"/)
    assert.deepEqual(Buffer.from(await legacy.arrayBuffer()), pdf)
    assert.equal(upstream.mock.calls.at(-1).arguments[0], "https://media.example/raw/sap-college/notices/legacy-key")
    assert.equal((await request("/uploads/missing-row")).status, 404)
    assert.equal((await request("/uploads/..%2Flegacy-key")).status, 400)
    upstreamStatus = 404
    assert.equal((await request("/uploads/legacy-key")).status, 404)
    upstreamStatus = 200
    upstreamBytes = Buffer.from("<html>upstream error</html>")
    const invalid = await request("/uploads/legacy-key")
    assert.equal(invalid.status, 502)
    assert.equal(invalid.headers.get("content-disposition"), null)
    const end = pdf.lastIndexOf("%%EOF")
    upstreamBytes = Buffer.concat([pdf.subarray(0, end), Buffer.alloc(19 * 1024 * 1024, 0x20), pdf.subarray(end)])
    const { promise, resolve } = Promise.withResolvers()
    pauseUpstream = promise
    reachedPause = Promise.withResolvers()
    let headersReceived = false
    const pending = request("/uploads/legacy-key", { signal: AbortSignal.timeout(5000) }).then(response => {
      headersReceived = true
      return response
    })
    try {
      await reachedPause.promise
      await new Promise(setImmediate)
      assert.equal(headersReceived, false)
    } finally {
      resolve()
    }
    const large = await pending
    assert.equal(large.status, 200)
    assert.deepEqual(Buffer.from(await large.arrayBuffer()), upstreamBytes)
  })

  await t.test("download deadline aborts a stalled upstream before sending attachment headers", async t => {
    t.mock.method(adapters["./db"], "query", async () => ({
      rows: [{ pdf_key: "sap-college/notices/stalled.pdf", original_filename: "stalled.pdf" }],
    }))
    const canceled = Promise.withResolvers()
    t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(Buffer.from("%PDF-1.7\n")) },
      cancel() { canceled.resolve() },
    })))
    const result = await request("/uploads/stalled.pdf")
    assert.equal(result.status, 504)
    assert.equal(result.headers.get("content-disposition"), null)
    await canceled.promise
  })

  await t.test("client disconnect cancels the upstream PDF download", async t => {
    t.mock.method(adapters["./db"], "query", async () => ({
      rows: [{ pdf_key: "sap-college/notices/closed", original_filename: null }],
    }))
    const started = Promise.withResolvers()
    const canceled = Promise.withResolvers()
    t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
      pull() { started.resolve() },
      cancel() { canceled.resolve() },
    })))
    const controller = new AbortController()
    const downloading = assert.rejects(request("/uploads/closed", { signal: controller.signal }), { name: "AbortError" })
    await started.promise
    controller.abort()
    await Promise.all([downloading, canceled.promise])
  })

  await t.test("download rejects declared and streamed oversize, short bodies and interrupted streams", async t => {
    t.mock.method(adapters["./db"], "query", async () => ({
      rows: [{ pdf_key: "sap-college/notices/limited.pdf", original_filename: "limited.pdf" }],
    }))
    const bytes = Buffer.from("%PDF-1.7\n%%EOF\n")
    const responses = [
      new Response(bytes, { headers: { "Content-Length": String(20 * 1024 * 1024 + 1) } }),
      new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(Buffer.alloc(20 * 1024 * 1024))
          controller.enqueue(bytes)
          controller.close()
        },
      })),
      new Response(bytes, { headers: { "Content-Length": String(bytes.length + 1) } }),
      new Response("%PDF-1.7\npartial body"),
      new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(bytes)
          controller.error(new Error("fixture stream failure"))
        },
      })),
    ]
    t.mock.method(globalThis, "fetch", async () => responses.shift())
    for (let i = 0; i < 5; i++) {
      const invalid = await request("/uploads/limited.pdf")
      assert.equal(invalid.status, 502)
      assert.equal(invalid.headers.get("content-disposition"), null)
    }
  })

  await t.test("invalid and valid enquiries share one limit under concurrency", async () => {
    assert.equal((await post("/enquiries", "{")).status, 400)
    assert.equal((await post("/enquiries", {})).status, 400)
    const enquiry = { name: "Test Student", email: "student@gmail.com", phone: "0123456789", message: "Example" }
    const responses = await Promise.all(Array.from({ length: 20 }, () => post("/enquiries", enquiry)))
    assert.equal(responses.filter(({ status }) => status === 201).length, 18)
    const blocked = responses.filter(({ status }) => status === 429)
    assert.equal(blocked.length, 2)
    assert.ok(blocked.every((r) => +r.headers.get("retry-after") > 0 && +r.headers.get("retry-after") <= 3600))
    assert.equal(writes.filter(({ sql }) => sql.includes("INSERT INTO enquiries")).length, 18)
    const success = await responses.find(({ status }) => status === 201).json()
    assert.equal(success.success, true)
    assert.equal(success.enquiry.message, enquiry.message)
  })

  await t.test("enquiries require a ten-digit phone string", async (t) => {
    // Start a fresh window after the concurrency test exhausted the shared IP's limit.
    const nextWindow = Date.now() + 60 * 60 * 1000
    t.mock.method(Date, "now", () => nextWindow)
    for (const phone of [undefined, null, "", 1234567890, "012345678", "01234567890", "012345678x"]) {
      const response = await post("/enquiries", { name: "Test Student", email: "student@gmail.com", phone, message: "Example" })
      assert.equal(response.status, 400, `phone = ${JSON.stringify(phone)}`)
    }
  })

  await t.test("uploads enforce MIME, signature, and size before Cloudinary", async () => {
    const pdf = readFileSync(path.join(__dirname, "uploads", "e8622978-8745-4aea-9031-218dfa4b58fa-smlds_pr_front_page_2026_27.pdf"))
    const jpeg = readFileSync(path.join(__dirname, "../src/imports/1000323351.jpg"))
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC0sAAAAASUVORK5CYII=", "base64")
    const webp = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64")
    function upload(route, field, data, type) {
      const body = new FormData()
      body.set("title", "Test upload")
      body.set("category", "General")
      body.set(field, new Blob([data], { type }), "test-file")
      return request(route, { method: "POST", headers: { authorization }, body })
    }
    assert.equal((await upload("/notices", "pdf", "%PDF-invalid", "application/pdf")).status, 400)
    assert.equal((await upload("/notices", "pdf", pdf, "text/plain")).status, 400)
    assert.equal((await upload("/gallery", "image", jpeg, "image/png")).status, 400)
    assert.equal((await upload("/gallery", "image", "malformed input", "image/webp")).status, 400)
    const malformed = await request("/gallery", {
      method: "POST",
      headers: { authorization, "content-type": "multipart/form-data; boundary=test" },
      body: "invalid multipart",
    })
    assert.equal(malformed.status, 400)
    assert.equal((await upload("/gallery", "image", Buffer.alloc(5 * 1024 * 1024 + 1), "image/jpeg")).status, 400)
    assert.equal((await upload("/notices", "pdf", Buffer.alloc(20 * 1024 * 1024 + 1), "application/pdf")).status, 400)
    assert.equal(uploads.length, 0)
    assert.equal((await upload("/notices", "pdf", pdf, "application/pdf")).status, 201)
    for (const [data, type] of [[jpeg, "image/jpeg"], [png, "image/png"], [webp, "image/webp"]]) {
      assert.equal((await upload("/gallery", "image", data, type)).status, 201)
    }
    assert.deepEqual(uploads.map(({ size }) => size), [pdf.length, jpeg.length, png.length, webp.length])
    assert.match(uploads[0].key, /^sap-college\/notices\//)
    assert.ok(uploads.slice(1).every(({ key }) => key.startsWith("sap-college/gallery/")))
  })

  for (const asset of [
    {
      resource: "notices", keyColumn: "pdf_key", upload: "uploadPdf", remove: "deletePdf",
      field: "pdf", type: "application/pdf", bytes: "%PDF-1.7\n%%EOF\n",
      noun: "notice", missing: "Notice not found.",
    },
    {
      resource: "gallery", keyColumn: "image_key", upload: "uploadImage", remove: "deleteImage",
      field: "image", type: "image/png",
      bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC0sAAAAASUVORK5CYII=", "base64"),
      noun: "gallery item", missing: "Gallery item not found.",
    },
  ]) {
    const route = "/" + asset.resource
    const db = adapters["./db"]
    const media = adapters["./cloudinary"]
    const internal = new Error("private upstream failure")

    for (const scenario of ["database failure", "missing", "no asset", "success", "cleanup failure"]) {
      await t.test(`${asset.resource} delete: ${scenario}`, async (t) => {
        const id = randomUUID()
        const key = `sap-college/${asset.resource}/${id}`
        let databaseCompleted = false
        let cleanupStartedAfterDelete = false
        const query = t.mock.method(db, "query", async () => {
          await new Promise((resolve) => setImmediate(resolve))
          if (scenario === "database failure") throw internal
          databaseCompleted = true
          return { rows: scenario === "missing" ? [] : [{
            [asset.keyColumn]: scenario === "no asset" ? null : key,
          }] }
        })
        const remove = t.mock.method(media, asset.remove, async () => {
          cleanupStartedAfterDelete = databaseCompleted
          if (scenario === "cleanup failure") throw internal
        })
        const log = t.mock.method(console, "error", () => {})
        const response = await request(route + "/" + id, { method: "DELETE", headers: { authorization } })
        assert.deepEqual(query.mock.calls.map(({ arguments: args }) => args), [
          [`DELETE FROM ${asset.resource} WHERE id = $1 RETURNING ${asset.keyColumn}`, [id]],
        ])
        const shouldRemove = scenario === "success" || scenario === "cleanup failure"
        assert.deepEqual(remove.mock.calls.map(({ arguments: args }) => args), shouldRemove ? [[key]] : [])
        if (shouldRemove) assert(cleanupStartedAfterDelete)
        if (scenario === "database failure") {
          assert.equal(response.status, 500)
          assert.deepEqual(await response.json(), { error: `Failed to delete ${asset.noun}.` })
        } else if (scenario === "missing") {
          assert.equal(response.status, 404)
          assert.deepEqual(await response.json(), { error: asset.missing })
        } else {
          assert.equal(response.status, 200)
          assert.deepEqual(await response.json(), { success: true })
        }
        if (scenario === "cleanup failure") {
          assert.deepEqual(log.mock.calls[0].arguments, [
            "Cloudinary cleanup pending", { operation: `${asset.noun} deleted`, key },
          ])
        }
      })
    }

    for (const scenario of ["upload failure", "insert rejected", "cleanup failure", "uncertain insert", "unique violation"]) {
      await t.test(`${asset.resource} upload: ${scenario}`, async (t) => {
        const calls = []
        let key
        t.mock.method(media, asset.upload, async (_buffer, publicId) => {
          calls.push("upload")
          key = publicId
          if (scenario === "upload failure") throw internal
        })
        const query = t.mock.method(db, "query", async () => {
          calls.push("insert")
          const code = scenario === "uncertain insert" ? "ECONNRESET"
            : scenario === "unique violation" ? "23505" : "23514"
          throw Object.assign(new Error(internal.message), { code })
        })
        const remove = t.mock.method(media, asset.remove, async () => {
          calls.push("cleanup")
          if (scenario === "cleanup failure") throw internal
        })
        const log = t.mock.method(console, "error", () => {})
        const body = new FormData()
        body.set("title", "Upload failure regression")
        body.set("category", "General")
        body.set(asset.field, new Blob([asset.bytes], { type: asset.type }), "test-file")
        const response = await request(route, { method: "POST", headers: { authorization }, body })
        assert.equal(response.status, 500)
        assert.deepEqual(await response.json(), { error: `Failed to create ${asset.noun}.` })
        assert(key.startsWith(`sap-college/${asset.resource}/`))
        if (scenario === "upload failure") {
          assert.deepEqual(calls, ["upload"])
        } else {
          assert.match(query.mock.calls[0].arguments[0], new RegExp(`INSERT INTO ${asset.resource}`))
          assert(query.mock.calls[0].arguments[1].includes(key))
          const shouldRemove = scenario === "insert rejected" || scenario === "cleanup failure"
          assert.deepEqual(calls, shouldRemove ? ["upload", "insert", "cleanup"] : ["upload", "insert"])
          assert.deepEqual(remove.mock.calls.map(({ arguments: args }) => args), shouldRemove ? [[key]] : [])
          if (scenario !== "insert rejected") {
            const operation = shouldRemove ? "insert rejected" : "insert requires reconciliation"
            assert.deepEqual(log.mock.calls.at(-1).arguments, ["Cloudinary cleanup pending", { operation, key }])
          }
        }
      })
    }
  }
})
