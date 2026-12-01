const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { once } = require("node:events")
const { readFileSync } = require("node:fs")
const path = require("node:path")
const { test } = require("node:test")
const { clientIp, createRateLimiter } = require("./rate-limit")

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
  DATABASE_URL: "unused-test-adapter",
  CLOUDINARY_CLOUD_NAME: "unused-test-adapter",
  CLOUDINARY_API_KEY: "unused-test-adapter",
  CLOUDINARY_API_SECRET: "unused-test-adapter",
})

const app = require("./server")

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
  const request = (route, options) => fetch(base + route, options)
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

  await t.test("invalid and valid enquiries share one limit under concurrency", async () => {
    assert.equal((await post("/enquiries", "{")).status, 400)
    assert.equal((await post("/enquiries", {})).status, 400)
    const enquiry = { name: "Test Student", email: "student@gmail.com", message: "Example" }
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
      field: "pdf", type: "application/pdf", bytes: "%PDF-1.7\n",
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
