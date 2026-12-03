const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const path = require("node:path")
const { test } = require("node:test")
const ts = require("typescript")
const pdfApi = require("../src/pages/pdfApi.ts")

const file = path.join(__dirname, "../src/pages/Admin.tsx")
const compiled = ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText
const tokenKey = "sap-college-admin-token"
const sessionKey = "sap-college-admin-session"
const submit = { preventDefault() {} }
const notice = {
  id: "fixture", title: "Fixture notice", category: "Admission", important: false,
  content: "", filename: null, originalName: null, uploadedAt: "2026-12-03T10:30:00Z",
}
const pdfNotice = { ...notice, filename: "fixture.pdf", originalName: "fixture.pdf" }
const galleryItem = {
  id: "fixture", title: "Fixture photo", description: "", filename: "fixture.jpg",
  uploadedAt: "2026-12-03T10:30:00Z",
}

// Exercise the component's rendered handlers with deferred HTTP responses.
function adminHarness(tab, token, ...responses) {
  const values = []
  const calls = []
  const confirmations = []
  const removedKeys = []
  const storage = new Map([["sap-college-admin-tab", tab]])
  if (token) storage.set(tokenKey, token)
  let pdfOrigin
  let cursor = 0
  const jsx = (type, props) => ({ type, props })
  const modules = {
    react: {
      useState(initial) {
        const index = cursor++
        if (!(index in values)) values[index] = typeof initial === "function" ? initial() : initial
        return [values[index], value => {
          values[index] = typeof value === "function" ? value(values[index]) : value
        }]
      },
      useRef(initial) { return values[cursor++] ??= { current: initial } },
      useEffect() {},
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-router": { Link: "Link" },
    "./enquiryTimestamp": require("../src/pages/enquiryTimestamp.ts"),
    "./pdfApi": { ...pdfApi, pdfApiUrl: pathname => pdfApi.pdfApiUrl(pathname, pdfOrigin) },
  }
  const exports = {}
  new Function("require", "exports", "sessionStorage", "fetch", "confirm", compiled)(
    name => modules[name], exports, {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => { removedKeys.push(key); storage.delete(key) },
    },
    async (url, init) => {
      calls.push({ url, init })
      assert.ok(responses.length, `Unexpected request: ${url}`)
      return responses.shift()
    },
    message => { confirmations.push(message); return true },
  )
  function view() {
    cursor = 0
    return flatten(exports.default())
  }
  return {
    calls, confirmations, removedKeys, storage, view,
    setPdfOrigin: value => { pdfOrigin = value },
    refresh: () => view().find(node => node.type === "button" && text(node).includes("Refresh")).props.onClick(),
    login: () => view().find(node => node.type === "form").props.onSubmit(submit),
    logout: () => view().find(node => node.type === "button" && text(node) === "Sign Out").props.onClick(),
    deleteEnquiry(index = 0) {
      const buttons = view().filter(node => node.type === "button" && text(node).includes("Delete"))
      buttons[index].props.onClick({ ...submit, stopPropagation() {} })
      return new Promise(setImmediate)
    },
  }
}

function flatten(node) {
  if (Array.isArray(node)) return node.flatMap(flatten)
  if (node?.props) return [node, ...flatten(node.props.children)]
  return typeof node === "string" || typeof node === "number" ? [node] : []
}

function text(node) {
  return flatten(node).filter(value => typeof value !== "object").join("")
}

function noticeForm(admin, file) {
  admin.view().find(node => node.type === "button" && text(node).includes("Publish New Notice")).props.onClick()
  admin.view().find(node => node.props?.placeholder === "Enter circular title...").props.onChange({
    target: { value: "Fixture notice" },
  })
  if (file) {
    admin.view().find(node => node.type === "input" && node.props.type === "file").props.onChange({
      target: { files: [file] },
    })
  }
  return () => admin.view().find(node => node.type === "form").props.onSubmit(submit)
}

test("direct PDF publish carries bearer auth and reuses its key after a failed request", async () => {
  const pending = Promise.withResolvers()
  const admin = adminHarness(
    "notices", "fixture-token", pending.promise,
    Response.json(pdfNotice, { status: 201 }), Response.json([]),
  )
  admin.setPdfOrigin("https://pdf.example")
  const file = new File(["%PDF-1.7\n%%EOF"], "परीक्षा.pdf", { type: "application/pdf" })
  const publish = noticeForm(admin, file)
  const first = publish()
  await publish()
  assert.equal(admin.calls.length, 1)
  pending.resolve(Response.json({ error: "Retry the same draft." }, { status: 504 }))
  await first
  assert.ok(admin.view().includes("Retry the same draft."))
  await publish()
  const [attempt, retry, refresh] = admin.calls
  assert.equal(attempt.url, "https://pdf.example/api/notices")
  assert.equal(retry.url, attempt.url)
  assert.equal(attempt.init.headers.get("Authorization"), "Bearer fixture-token")
  const key = attempt.init.headers.get("Idempotency-Key")
  assert.ok(key)
  assert.equal(retry.init.headers.get("Idempotency-Key"), key)
  assert.equal(attempt.init.body.get("pdf").name, file.name)
  assert.equal(refresh.url, "/api/notices")
})

test("fallback PDF publish uses the relative API and expires the session on 401", async () => {
  const admin = adminHarness("notices", "fixture-token", new Response(null, { status: 401 }))
  admin.storage.set(sessionKey, "active")
  const publish = noticeForm(admin, new File(["%PDF-1.7\n"], "fixture.pdf", { type: "application/pdf" }))
  await publish()
  assert.equal(admin.calls[0].url, "/api/notices")
  assert.equal(admin.calls.length, 1)
  assert.equal(admin.storage.has(tokenKey), false)
  assert.equal(admin.storage.has(sessionKey), false)
  assert.ok(admin.view().includes("Your admin session has expired. Please sign in again."))
})

test("an HTML response cannot confirm an admin PDF publish", async () => {
  const admin = adminHarness("notices", "fixture-token", new Response("<html>unexpected</html>"))
  const publish = noticeForm(admin, new File(["%PDF-1.7\n"], "fixture.pdf", { type: "application/pdf" }))
  await publish()
  assert.equal(admin.calls.length, 1)
  assert.ok(admin.view().includes("Could not confirm publishing. Retry the same PDF draft."))
})

test("notice publication without a PDF stays on the relative API even when direct routing is configured", async () => {
  const admin = adminHarness("notices", "fixture-token", Response.json(notice, { status: 201 }), Response.json([]))
  admin.setPdfOrigin("https://pdf.example")
  await noticeForm(admin)()
  assert.equal(admin.calls[0].url, "/api/notices")
  assert.equal(admin.calls[0].init.headers.has("Idempotency-Key"), false)
})

for (const payload of [{}, { token: null }, { token: "" }, { token: "  " }, { token: 42 }]) {
  test(`malformed login token is rejected and retry succeeds: ${JSON.stringify(payload)}`, async () => {
    const admin = adminHarness("enquiries", null, Response.json(payload), Response.json({ token: "valid-token" }))
    await admin.login()
    assert.ok(admin.view().includes("The server returned an invalid sign-in response. Please try again."))
    assert.equal(admin.storage.has(tokenKey), false)
    assert.equal(admin.storage.has(sessionKey), false)
    await admin.login()
    assert.equal(admin.storage.get(tokenKey), "valid-token")
    assert.equal(admin.storage.get(sessionKey), "active")
  })
}

test("a GET started before a successful mark-as-read PATCH cannot restore Unread", async () => {
  const row = {
    id: "fixture", name: "Fixture Student", email: "", phone: "", subject: "", message: "",
    submittedAt: "2026-12-03T10:30:00Z", read: false,
  }
  const old = Promise.withResolvers()
  const patch = Promise.withResolvers()
  const fresh = Promise.withResolvers()
  const admin = adminHarness("enquiries", "fixture-token",
    Response.json([row]), patch.promise, old.promise, fresh.promise)
  await admin.refresh()
  const expand = admin.view().find(node =>
    node.type === "div" && node.props.className?.includes("cursor-pointer") && text(node).includes(row.name),
  )
  const marking = expand.props.onClick()
  const refreshing = admin.refresh()
  assert.equal(admin.calls[1].init.method, "PATCH")
  patch.resolve(Response.json({ success: true }))
  await marking
  assert.equal(admin.calls[2].init.signal.aborted, true)
  assert.equal(admin.calls[3].url, "/api/enquiries")

  fresh.resolve(Response.json([{ ...row, read: true }]))
  await new Promise(setImmediate)
  old.resolve(Response.json([row]))
  await refreshing
  assert.ok(admin.view().includes(row.name))
  assert.equal(text(admin.view()).includes("1 unread"), false)
  assert.equal(admin.view().includes("Loading enquiries..."), false)
})

const enquiry = {
  id: "fixture", name: "Fixture Student", email: "", phone: "", subject: "", message: "",
  submittedAt: "2026-12-03T10:30:00Z", read: false,
}

async function loadEnquiriesForDeletion(...responses) {
  const admin = adminHarness("enquiries", "fixture-token", ...responses)
  admin.storage.set(sessionKey, "active")
  await admin.refresh()
  return admin
}

test("enquiry DELETE 401 clears the expired session", async () => {
  const admin = await loadEnquiriesForDeletion(Response.json([enquiry]), new Response(null, { status: 401 }))
  await admin.deleteEnquiry()
  assert.equal(admin.calls[1].init.method, "DELETE")
  assert.equal(admin.storage.has(tokenKey), false)
  assert.equal(admin.storage.has(sessionKey), false)
  assert.ok(admin.view().includes("Your admin session has expired. Please sign in again."))
  assert.equal(admin.calls.length, 2)
})

test("enquiry DELETE 500 preserves the session", async () => {
  const admin = await loadEnquiriesForDeletion(Response.json([enquiry]), new Response(null, { status: 500 }))
  await admin.deleteEnquiry()
  assert.equal(admin.storage.get(tokenKey), "fixture-token")
  assert.equal(admin.storage.get(sessionKey), "active")
  assert.ok(admin.view().includes("Delete failed"))
})

test("a stale enquiry DELETE 401 cannot clear a newer session", async () => {
  const pending = Promise.withResolvers()
  const admin = await loadEnquiriesForDeletion(
    Response.json([enquiry]), pending.promise, Response.json({ token: "new-session-token" }),
    Response.json([enquiry]),
  )
  await admin.deleteEnquiry()
  admin.logout()
  assert.equal(admin.calls[1].init.signal.aborted, true)
  await admin.login()
  await admin.refresh()
  pending.resolve(new Response(null, { status: 401 }))
  await new Promise(setImmediate)
  assert.equal(admin.storage.get(tokenKey), "new-session-token")
  assert.equal(admin.storage.get(sessionKey), "active")
  assert.ok(admin.view().includes(enquiry.name))
  assert.doesNotMatch(text(admin.view()), /session has expired|Delete failed/)
})

test("a failed enquiry DELETE preserves the current enquiry list", async () => {
  const other = { ...enquiry, id: "second", name: "Second Student", read: true }
  const admin = await loadEnquiriesForDeletion(
    Response.json([enquiry, other]), new Response(null, { status: 500 }),
  )
  await admin.deleteEnquiry()
  assert.equal(admin.calls[1].url, "/api/enquiries/fixture")
  assert.ok(admin.view().includes("Delete failed"))
  assert.ok(admin.view().includes(enquiry.name))
  assert.ok(admin.view().includes(other.name))
  assert.match(text(admin.view()), /1 unread/)
  assert.doesNotMatch(text(admin.view()), /No enquiries yet|Could not load enquiries/)
  assert.equal(admin.calls.length, 2)
})

for (const [tab, field, loading] of [
  ["notices", "title", "Loading notices..."],
  ["gallery", "title", "Loading gallery..."],
]) {
  function row(title) {
    return { id: title, [field]: title, uploadedAt: "2026-12-03T10:30:00Z", category: "General", filename: "fixture" }
  }

  test(`${tab}: superseded GET cannot overwrite newer data`, async () => {
    const old = Promise.withResolvers()
    const fresh = Promise.withResolvers()
    const admin = adminHarness(tab, "fixture-token", old.promise, fresh.promise)
    const first = admin.refresh()
    const second = admin.refresh()
    assert.equal(admin.calls[0].init.signal.aborted, true)
    fresh.resolve(Response.json([row("Newer result")]))
    await second
    old.resolve(Response.json([row("Older result")]))
    await first
    assert.ok(admin.view().includes("Newer result"))
    assert.equal(admin.view().includes("Older result"), false)
  })

  test(`${tab}: superseded failure cannot clear new loading state or display an error`, async () => {
    const old = Promise.withResolvers()
    const fresh = Promise.withResolvers()
    const admin = adminHarness(tab, "fixture-token", old.promise, fresh.promise)
    const first = admin.refresh()
    const second = admin.refresh()
    old.resolve(new Response(null, { status: 500 }))
    await first
    assert.ok(admin.view().includes(loading))
    fresh.resolve(Response.json([row("Current result")]))
    await second
    assert.ok(admin.view().includes("Current result"))
    assert.doesNotMatch(text(admin.view()), /Could not/)
  })
}

function galleryForm(admin) {
  admin.view().find(node => node.type === "button" && text(node).includes("Add Event Photo")).props.onClick()
  admin.view().find(node => node.props?.placeholder === "e.g. Annual Sports 2K26").props.onChange({
    target: { value: galleryItem.title },
  })
  admin.view().find(node => node.type === "input" && node.props.type === "file").props.onChange({
    target: { files: [new File(["fixture"], "fixture.jpg", { type: "image/jpeg" })] },
  })
  return () => admin.view().find(node => node.type === "form").props.onSubmit(submit)
}

function markEnquiry(admin) {
  return admin.view().find(node =>
    node.type === "div" && node.props.className?.includes("cursor-pointer") && text(node).includes(enquiry.name),
  ).props.onClick()
}

function deleteItem(admin, index = 0) {
  return admin.view().filter(node => node.type === "button" && text(node).includes("Delete"))[index].props.onClick()
}

const operations = [
  { name: "mark enquiry read", tab: "enquiries", row: enquiry, trigger: admin => () => markEnquiry(admin),
    url: "/api/enquiries/fixture/read", method: "PATCH", status: 200, payload: { success: true },
    pending: /1 unread/, success: /Fixture Student/ },
  { name: "delete enquiry", tab: "enquiries", row: enquiry, trigger: admin => () => admin.deleteEnquiry(),
    url: "/api/enquiries/fixture", method: "DELETE", status: 200, payload: { success: true, deleted: { name: enquiry.name } },
    pending: /Fixture Student/, success: /No enquiries yet/, refresh: true },
  { name: "publish notice", tab: "notices", trigger: noticeForm,
    url: "/api/notices", method: "POST", status: 201, payload: notice,
    pending: /Publish Notice/, success: /Fixture notice/, refresh: true },
  { name: "publish PDF notice", tab: "notices",
    trigger: admin => noticeForm(admin, new File(["%PDF-1.7\n%%EOF"], "fixture.pdf", { type: "application/pdf" })),
    url: "/api/notices", method: "POST", status: 200, payload: pdfNotice,
    pending: /Publish Notice/, success: /fixture\.pdf/, refresh: true },
  { name: "delete notice", tab: "notices", row: notice, trigger: admin => () => deleteItem(admin),
    url: "/api/notices/fixture", method: "DELETE", status: 200, payload: { success: true },
    pending: /Fixture notice/, success: /No notices/ },
  { name: "upload gallery image", tab: "gallery", trigger: galleryForm,
    url: "/api/gallery", method: "POST", status: 201, payload: galleryItem,
    pending: /Save Photo/, success: /Fixture photo/, refresh: true },
  { name: "delete gallery image", tab: "gallery", row: galleryItem, trigger: admin => () => deleteItem(admin),
    url: "/api/gallery/fixture", method: "DELETE", status: 200, payload: { success: true },
    pending: /Fixture photo/, success: /No gallery photos yet/ },
]

async function prepareMutation(operation, ...responses) {
  const initial = operation.row ? [Response.json([operation.row])] : []
  const admin = adminHarness(operation.tab, "fixture-token", ...initial, ...responses)
  admin.storage.set(sessionKey, "active")
  if (operation.row) await admin.refresh()
  return { admin, trigger: operation.trigger(admin), initialCalls: initial.length }
}

function successfulMutation(operation) {
  return [
    Response.json(operation.payload, { status: operation.status }),
    ...(operation.refresh ? [Response.json(operation.method === "DELETE" ? [] : [operation.payload])] : []),
  ]
}

const invalidResponses = [
  ["HTML 200", () => new Response("<html>SPA fallback</html>", { headers: { "Content-Type": "text/html" } })],
  ["malformed JSON 200", () => new Response("{", { headers: { "Content-Type": "application/json" } })],
  ["unexpected JSON 200", () => Response.json({ unexpected: true })],
  ["unexpected JSON at the expected status", operation => Response.json({ success: "true" }, { status: operation.status })],
  ["400", () => Response.json({ error: "Fixture bad request." }, { status: 400 }), /Fixture bad request/],
  ["500", () => Response.json({ error: "Fixture server failure." }, { status: 500 }), /Fixture server failure/],
]

for (const operation of operations) {
  for (const [label, response, message] of invalidResponses) {
    test(`${operation.name}: ${label} preserves state and allows a successful retry`, async () => {
      const { admin, trigger, initialCalls } = await prepareMutation(
        operation, response(operation), ...successfulMutation(operation),
      )
      await trigger()
      assert.equal(admin.calls.length, initialCalls + 1)
      assert.equal(admin.calls.at(-1).url, operation.url)
      assert.equal(admin.calls.at(-1).init.method, operation.method)
      assert.equal(admin.storage.get(tokenKey), "fixture-token")
      assert.match(text(admin.view()), operation.pending)
      assert.match(text(admin.view()), message || /unexpected response|Retry the same PDF draft/)
      if (operation.method === "PATCH") await trigger() // Collapse before retrying.
      await trigger()
      assert.equal(admin.calls.length, initialCalls + 2 + Number(Boolean(operation.refresh)))
      assert.match(text(admin.view()), operation.success)
      if (operation.method === "PATCH") assert.doesNotMatch(text(admin.view()), /1 unread/)
      if (operation.method === "POST") assert.equal(admin.view().some(node => node.type === "form"), false)
    })
  }

  test(`${operation.name}: 401 expires the session and skips success handling`, async () => {
    const { admin, trigger, initialCalls } = await prepareMutation(operation, new Response(null, { status: 401 }))
    await trigger()
    assert.equal(admin.calls.length, initialCalls + 1)
    assert.equal(admin.storage.has(tokenKey), false)
    assert.equal(admin.storage.has(sessionKey), false)
    assert.match(text(admin.view()), /session has expired/)
  })

  test(`${operation.name}: a network failure preserves the session and pending changes`, async () => {
    const pending = Promise.withResolvers()
    const { admin, trigger, initialCalls } = await prepareMutation(operation, pending.promise)
    const attempting = trigger()
    pending.reject(new TypeError("Fixture network failure"))
    await attempting
    assert.equal(admin.calls.length, initialCalls + 1)
    assert.equal(admin.storage.get(tokenKey), "fixture-token")
    assert.match(text(admin.view()), operation.pending)
    assert.doesNotMatch(text(admin.view()), /session has expired/)
  })

  test(`${operation.name}: repeated clicks issue one pending request`, async () => {
    const pending = Promise.withResolvers()
    const [response, ...refresh] = successfulMutation(operation)
    const { admin, trigger, initialCalls } = await prepareMutation(operation, pending.promise, ...refresh)
    const first = trigger()
    if (operation.method === "PATCH") await trigger() // Collapse the expanded enquiry.
    await trigger()
    assert.equal(admin.calls.length, initialCalls + 1)
    if (operation.method === "DELETE") assert.equal(admin.confirmations.length, 1)
    pending.resolve(response)
    await first
    await new Promise(setImmediate)
    assert.equal(admin.calls.length, initialCalls + 1 + Number(Boolean(operation.refresh)))
    assert.match(text(admin.view()), operation.success)
  })
}

test("different notice deletions proceed independently and concurrent 401s log out once", async () => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const admin = adminHarness("notices", "fixture-token",
    Response.json([notice, { ...notice, id: "other", title: "Other notice" }]), first.promise, second.promise)
  await admin.refresh()
  const deleting = [deleteItem(admin, 0), deleteItem(admin, 1)]
  assert.deepEqual(admin.calls.slice(1).map(call => call.url), ["/api/notices/fixture", "/api/notices/other"])
  first.resolve(new Response(null, { status: 401 }))
  second.resolve(new Response(null, { status: 401 }))
  await Promise.all(deleting)
  assert.deepEqual(admin.removedKeys, [sessionKey, tokenKey])
  assert.match(text(admin.view()), /session has expired/)
})

test("a stale gallery DELETE 401 cannot clear a newer session or release its pending guard", async () => {
  const stale = Promise.withResolvers()
  const current = Promise.withResolvers()
  const admin = adminHarness("gallery", "fixture-token", Response.json([galleryItem]), stale.promise,
    Response.json({ token: "new-session-token" }), current.promise)
  await admin.refresh()
  const oldDelete = deleteItem(admin)
  admin.logout()
  await admin.login()
  const newDelete = deleteItem(admin)
  stale.resolve(new Response(null, { status: 401 }))
  await oldDelete
  await deleteItem(admin)
  assert.equal(admin.calls.length, 4)
  assert.equal(admin.confirmations.length, 2)
  assert.equal(admin.storage.get(tokenKey), "new-session-token")
  current.resolve(Response.json({ success: true }))
  await newDelete
  assert.doesNotMatch(text(admin.view()), /Fixture photo|session has expired/)
})

test("authenticated notices GET expires the session while public gallery GET does not", async () => {
  const notices = adminHarness("notices", "fixture-token", new Response(null, { status: 401 }))
  await notices.refresh()
  assert.equal(notices.storage.has(tokenKey), false)
  assert.match(text(notices.view()), /session has expired/)

  const gallery = adminHarness("gallery", "fixture-token", new Response(null, { status: 401 }))
  await gallery.refresh()
  assert.equal(gallery.storage.get(tokenKey), "fixture-token")
  assert.match(text(gallery.view()), /Could not load gallery/)
})
