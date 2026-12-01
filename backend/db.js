const { Pool } = require("pg")

const networkErrorCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "EPIPE",
  "CERT_HAS_EXPIRED",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
])

function diagnosticCode(error) {
  const code = error?.code
  if (networkErrorCodes.has(code)) return code
  // PostgreSQL server errors carry a five-character SQLSTATE and severity.
  if (typeof error?.severity === "string" && typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
    return code
  }
  return "UNKNOWN"
}

// Initialize the database connection pool using DATABASE_URL
// The pool automatically manages concurrent connections
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
})

// Centralized error handling for unexpected pool errors
pool.on("error", (error) => {
  console.error("Unexpected error on idle database client", { code: diagnosticCode(error) })
  process.exit(-1)
})

/**
 * A simple query wrapper that acts identically to pool.query
 */
const query = async (text, params) => {
  try {
    const res = await pool.query(text, params)
    return res
  } catch (error) {
    // Log the error internally but do not leak SQL statements or credentials
    console.error("Database query error", { code: diagnosticCode(error) })
    throw error
  }
}

module.exports = {
  query,
  pool,
}
