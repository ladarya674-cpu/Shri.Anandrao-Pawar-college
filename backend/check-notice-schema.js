const schemaQuery = `
  SELECT atttypid = 'pg_catalog.text'::regtype AS is_text,
         NOT attnotnull AS is_nullable
  FROM pg_catalog.pg_attribute
  WHERE attrelid = pg_catalog.to_regclass('notices')
    AND attname = 'original_filename' AND attnum > 0 AND NOT attisdropped
`

async function checkNoticeSchema(pool, output = console) {
  try {
    const { rows: [column] } = await pool.query(schemaQuery)
    if (!column?.is_text || !column.is_nullable) {
      output.error("Notice schema preflight failed: notices.original_filename must exist as nullable text.")
      return 1
    }
    output.log("Notice schema preflight passed: notices.original_filename is nullable text.")
    return 0
  } catch {
    output.error("Notice schema preflight failed: could not query the database. Check the target connection and permissions.")
    return 1
  }
}

async function main() {
  require("dotenv").config({ quiet: true })
  if (!process.env.DATABASE_URL) {
    console.error("Notice schema preflight requires DATABASE_URL for the approved target database.")
    return 1
  }

  const { pool } = require("./db")
  try {
    return await checkNoticeSchema(pool)
  } finally {
    await pool.end()
  }
}

if (require.main === module) {
  main().then(code => { process.exitCode = code }).catch(() => {
    console.error("Notice schema preflight could not complete.")
    process.exitCode = 1
  })
}

module.exports = { checkNoticeSchema }
