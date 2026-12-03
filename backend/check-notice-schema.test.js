const assert = require("node:assert/strict")
const { test } = require("node:test")
const { checkNoticeSchema } = require("./check-notice-schema")

for (const [name, rows, expected] of [
  ["nullable text", [{ is_text: true, is_nullable: true }], 0],
  ["missing column", [], 1],
  ["wrong type", [{ is_text: false, is_nullable: true }], 1],
  ["non-nullable column", [{ is_text: true, is_nullable: false }], 1],
]) {
  test(`notice schema preflight: ${name}`, async () => {
    const messages = []
    const pool = { async query(sql) {
      assert.match(sql, /^\s*SELECT\b/)
      assert.match(sql, /'pg_catalog.text'::regtype/)
      assert.match(sql, /NOT attnotnull/)
      assert.match(sql, /to_regclass\('notices'\)/)
      assert.match(sql, /attname = 'original_filename'/)
      return { rows }
    } }
    const status = await checkNoticeSchema(pool, {
      log: message => messages.push(message), error: message => messages.push(message),
    })
    assert.equal(status, expected)
    assert.match(messages.join(" "), /notices\.original_filename/)
  })
}

test("notice schema preflight suppresses raw database errors", async () => {
  const messages = []
  const pool = { async query() { throw new Error("sensitive fixture connection detail") } }
  const status = await checkNoticeSchema(pool, { error: message => messages.push(message) })
  assert.equal(status, 1)
  assert.match(messages.join(" "), /could not query the database/)
  assert.doesNotMatch(messages.join(" "), /sensitive fixture/)
})
