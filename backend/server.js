if (require.main === module) require("dotenv").config({ quiet: true })

/**
 * SAP College Notice Board — Express Backend
 * Handles PDF notice uploads, persistent storage, and REST API
 */

const express = require("express")

const multer = require("multer")

const cors = require("cors")

const crypto = require("crypto")

const { createRateLimiter } = require("./rate-limit")

const { v4: uuidv4 } = require("uuid")

const { query } = require("./db")
const {
  uploadImage,
  uploadPdf,
  deleteImage,
  deletePdf,
  getCloudinaryUrl,
} = require("./cloudinary")

const app = express()

async function cleanupAsset(removeAsset, key, operation) {
  if (!key) return

  try {
    await removeAsset(key)
  } catch {
    console.error("Cloudinary cleanup pending", { operation, key })
  }
}

async function cleanupAfterInsertFailure(error, removeAsset, key) {
  if (!key) return

  // Only compensate when PostgreSQL definitively rejected the insert.
  // A lost connection can hide a committed insert, and a unique violation
  // can indicate that the key is already in use.
  if (/^(22|23)[0-9A-Z]{3}$/.test(error?.code) && error.code !== "23505") {
    await cleanupAsset(removeAsset, key, "insert rejected")
  } else {
    console.error("Cloudinary cleanup pending", {
      operation: "insert requires reconciliation",
      key,
    })
  }
}

const PORT = Number(process.env.PORT) || 3001

const ADMIN_USERNAME = process.env.ADMIN_USERNAME
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN

const DATABASE_URL = process.env.DATABASE_URL
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME
const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY
const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET

if (
  !ADMIN_USERNAME ||
  !ADMIN_PASSWORD ||
  !SESSION_SECRET ||
  !FRONTEND_ORIGIN ||
  !DATABASE_URL ||
  !CLOUDINARY_CLOUD_NAME ||
  !CLOUDINARY_API_KEY ||
  !CLOUDINARY_API_SECRET
) {
  console.error("CRITICAL ERROR: Missing required environment variables.")
  console.error(
    "Please ensure all required authentication, database, and storage variables are set in your environment.",
  )
  process.exit(1)
}

const trustCloudflare =
  process.env.NODE_ENV === "production" && process.env.TRUST_CLOUDFLARE_CLIENT_IP === "true"

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 10,
  message: "Too many login attempts. Try again later.",
  trustCloudflare,
})
const enquiryLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxAttempts: 20,
  message: "Too many enquiries submitted. Please try again later.",
  trustCloudflare,
})

// ─── Middleware ───────────────────────────────────────────────────────────────

app.disable("x-powered-by")
app.disable("trust proxy")

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff")

  res.setHeader("X-Frame-Options", "DENY")

  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin")

  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  )

  if (process.env.NODE_ENV === "production") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    )
  }

  next()
})

app.use(cors({ origin: FRONTEND_ORIGIN }))

app.post("/api/admin/login", loginLimiter.count)
app.post("/api/enquiries", enquiryLimiter.count)

app.use(express.json({ limit: "100kb" }))

// Serve uploaded files via redirect to Object Storage
app.get("/api/uploads/gallery/:filename", (req, res) => {
  const { filename } = req.params
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ error: "Invalid filename format." })
  }
  const publicId = `sap-college/gallery/${filename.split(".")[0]}`
  res.redirect(getCloudinaryUrl(publicId, "image"))
})
app.get("/api/uploads/:filename", (req, res) => {
  const { filename } = req.params
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return res.status(400).json({ error: "Invalid filename format." })
  }
  const publicId = `sap-college/notices/${filename.split(".")[0]}`
  res.redirect(getCloudinaryUrl(publicId, "raw"))
})

// ─── Multer — PDF Upload Config ───────────────────────────────────────────────

class UploadTypeError extends Error {}

const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true)
    } else {
      cb(new UploadTypeError("Only PDF files are allowed."), false)
    }
  },
  limits: { fileSize: 20 * 1024 * 1024, fields: 8, files: 1 }, // 20 MB max
})

// ─── Multer — Gallery Upload Config ───────────────────────────────────────────

const galleryUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_req, file, cb) => {
    const allowedMime = ["image/jpeg", "image/png", "image/webp"]
    if (allowedMime.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(new UploadTypeError("Only JPEG, PNG, and WebP images are allowed."), false)
    }
  },
  limits: { fileSize: 5 * 1024 * 1024, fields: 8, files: 1 }, // 5 MB max
})

// Local JSON helpers removed in favor of PostgreSQL

function formatBytes(bytes) {
  if (!bytes) return null

  if (bytes < 1024) return `${bytes} B`

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function createAdminToken() {
  const payload = Buffer.from(
    JSON.stringify({
      sub: ADMIN_USERNAME,

      exp: Date.now() + SESSION_DURATION_MS,
    }),
  ).toString("base64url")

  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url")

  return `${payload}.${signature}`
}

function requireAdmin(req, res, next) {
  res.setHeader("Cache-Control", "no-store")

  const authorization = req.get("authorization") || ""

  const bearer = /^Bearer (\S+)$/.exec(authorization)
  if (!bearer)
    return res.status(401).json({ error: "Admin authentication required." })

  const parts = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(bearer[1])
  if (!parts)
    return res.status(401).json({ error: "Invalid admin session." })

  const [, payload, signature] = parts
  const expectedSignature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url")

  if (!safeEqual(signature, expectedSignature))
    return res.status(401).json({ error: "Invalid admin session." })

  try {
    const session = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    )

    if (
      session.sub !== ADMIN_USERNAME ||
      !Number.isSafeInteger(session.exp) ||
      session.exp <= Date.now()
    ) {
      return res.status(401).json({ error: "Admin session expired." })
    }

    req.admin = session.sub

    next()
  } catch {
    return res.status(401).json({ error: "Invalid admin session." })
  }
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false

  const leftDigest = crypto.createHash("sha256").update(left).digest()
  const rightDigest = crypto.createHash("sha256").update(right).digest()
  return crypto.timingSafeEqual(leftDigest, rightDigest)
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.post("/api/admin/login", (req, res) => {
  res.setHeader("Cache-Control", "no-store")
  const { username, password } = req.body || {}

  const usernameMatches = safeEqual(username, ADMIN_USERNAME)
  const passwordMatches = safeEqual(password, ADMIN_PASSWORD)
  if (!usernameMatches || !passwordMatches) {
    return res.status(401).json({ error: "Invalid username or password." })
  }

  loginLimiter.reset(req)

  res.json({ token: createAdminToken(), expiresIn: SESSION_DURATION_MS })
})

/**
 * GET /api/notices
 * Returns all notices sorted newest-first
 */

app.get("/api/notices", async (_req, res) => {
  try {
    const { rows } = await query(
      "SELECT * FROM notices ORDER BY created_at DESC",
    )
    // Map database snake_case fields back to frontend expected camelCase
    const notices = rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      important: r.important,
      content: r.content || "",
      filename: r.pdf_key
        ? r.pdf_key.replace("sap-college/notices/", "")
        : null,
      uploadedAt: r.created_at,
    }))
    res.json(notices)
  } catch {
    console.error("Error fetching notices")
    res.status(500).json({ error: "Failed to fetch notices" })
  }
})

/**
 * POST /api/notices
 * Create a new notice (with optional PDF upload)
 * Body (multipart/form-data):
 *   - title       (string, required)
 *   - category    (string, required)
 *   - important   (boolean string: "true" | "false")
 *   - content     (string, optional)
 *   - pdf         (file, optional — must be PDF)
 */

app.post(
  "/api/notices",
  requireAdmin,
  upload.single("pdf"),
  async (req, res) => {
    try {
      const { title, category, important, content } = req.body

      if (!title || typeof title !== "string" || !title.trim()) {
        return res.status(400).json({ error: "Title is required." })
      }

      if (title.trim().length > 200) {
        return res.status(400).json({ error: "Title is too long." })
      }

      if (!category || typeof category !== "string" || !category.trim()) {
        return res.status(400).json({ error: "Category is required." })
      }

      if (category.trim().length > 50) {
        return res.status(400).json({ error: "Category is too long." })
      }

      if (
        content &&
        (typeof content !== "string" || content.trim().length > 5000)
      ) {
        return res.status(400).json({ error: "Content is too long." })
      }

      const id = uuidv4()
      let pdfKey = null

      if (req.file) {
        const { buffer } = req.file
        delete req.file.buffer
        if (!/^%PDF-[12]\.[0-9][\r\n]/.test(buffer.toString("latin1", 0, 9))) {
          return res
            .status(400)
            .json({ error: "Uploaded file is not a valid PDF." })
        }

        // Use UUID as public_id for Cloudinary
        pdfKey = `sap-college/notices/${id}`
        await uploadPdf(buffer, pdfKey)
      }

      const now = new Date().toISOString()
      const isImportant = important === "true" || important === true

      try {
        await query(
          `
        INSERT INTO notices (id, title, category, content, important, pdf_key, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
          [
            id,
            title.trim(),
            category.trim(),
            content ? content.trim() : null,
            isImportant,
            pdfKey,
            now,
          ],
        )
      } catch (error) {
        console.error("Database insert error", { operation: "create notice" })
        await cleanupAfterInsertFailure(error, deletePdf, pdfKey)
        return res.status(500).json({ error: "Failed to create notice." })
      }

      const notice = {
        id,
        title: title.trim(),
        category: category.trim(),
        important: isImportant,
        content: content ? content.trim() : "",
        filename: pdfKey ? pdfKey.replace("sap-college/notices/", "") : null,
        uploadedAt: now,
      }

      res.status(201).json(notice)
    } catch {
      console.error("Error creating notice")
      res.status(500).json({ error: "Failed to create notice." })
    }
  },
)

/**
 * DELETE /api/notices/:id
 * Delete a notice and its associated PDF file
 */

app.delete("/api/notices/:id", requireAdmin, async (req, res) => {
  const { id } = req.params

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (!uuidRegex.test(id))
    return res.status(400).json({ error: "Invalid ID format." })

  try {
    const { rows } = await query(
      "DELETE FROM notices WHERE id = $1 RETURNING pdf_key",
      [id],
    )
    if (rows.length === 0) {
      return res.status(404).json({ error: "Notice not found." })
    }

    await cleanupAsset(deletePdf, rows[0].pdf_key, "notice deleted")

    res.json({ success: true })
  } catch {
    console.error("Error deleting notice")
    res.status(500).json({ error: "Failed to delete notice." })
  }
})

/**
 * GET /api/notices/:id
 * Get a single notice by ID
 */

app.get("/api/notices/:id", async (req, res) => {
  const { id } = req.params

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (!uuidRegex.test(id))
    return res.status(400).json({ error: "Invalid ID format." })

  try {
    const { rows } = await query("SELECT * FROM notices WHERE id = $1", [id])
    if (rows.length === 0)
      return res.status(404).json({ error: "Notice not found." })

    const r = rows[0]
    res.json({
      id: r.id,
      title: r.title,
      category: r.category,
      important: r.important,
      content: r.content || "",
      filename: r.pdf_key
        ? r.pdf_key.replace("sap-college/notices/", "")
        : null,
      uploadedAt: r.created_at,
    })
  } catch {
    console.error("Error fetching notice")
    res.status(500).json({ error: "Failed to fetch notice." })
  }
})

// Legacy file system logic removed

// ─── Enquiry Routes ───────────────────────────────────────────────────────────

/**
 * GET /api/enquiries
 * Returns all enquiries sorted newest-first
 */

app.get("/api/enquiries", requireAdmin, async (_req, res) => {
  try {
    const { rows } = await query(
      "SELECT * FROM enquiries ORDER BY created_at DESC",
    )
    const enquiries = rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone || "",
      subject: r.subject || "",
      message: r.message,
      read: r.read,
      submittedAt: r.created_at,
    }))
    res.json(enquiries)
  } catch {
    console.error("Error fetching enquiries")
    res.status(500).json({ error: "Failed to fetch enquiries." })
  }
})

/**
 * POST /api/enquiries
 * Submit a new student enquiry (Gmail only)
 * Body (JSON): { name, email, phone, subject, message }
 */

app.post("/api/enquiries", async (req, res) => {
  const { name, email, phone, subject, message } = req.body || {}

  // Validate required fields

  if (typeof name !== "string" || !name.trim())
    return res.status(400).json({ error: "Name is required." })

  if (typeof email !== "string" || !email.trim())
    return res.status(400).json({ error: "Email is required." })

  if (typeof message !== "string" || !message.trim())
    return res.status(400).json({ error: "Message is required." })

  if (typeof name !== "string" || !/^[A-Za-z ]+$/.test(name.trim())) {
    return res
      .status(400)
      .json({ error: "Name must contain letters and spaces only." })
  }

  if (name.trim().length > 80)
    return res.status(400).json({ error: "Name is too long." })

  if (email.trim().length > 120)
    return res.status(400).json({ error: "Email is too long." })

  if (message.trim().length > 2000)
    return res.status(400).json({ error: "Message is too long." })

  // Phone is optional, but a supplied number must contain exactly 10 digits.

  if (phone && (typeof phone !== "string" || !/^\d{10}$/.test(phone.trim()))) {
    return res
      .status(400)
      .json({ error: "Phone number must contain exactly 10 digits." })
  }

  // Gmail-only validation

  const gmailRegex = /^[a-zA-Z0-9._%+\-]+@gmail\.com$/i

  if (!gmailRegex.test(email.trim())) {
    return res
      .status(400)
      .json({ error: "Only Gmail addresses (@gmail.com) are accepted." })
  }

  if (subject && (typeof subject !== "string" || subject.length > 255)) {
    return res.status(400).json({ error: "Invalid subject." })
  }

  try {
    const id = uuidv4()
    const nowIso = new Date().toISOString()
    const cleanName = name.trim()
    const cleanEmail = email.trim().toLowerCase()
    const cleanPhone = phone ? phone.trim() : null
    const cleanSubject = subject || "General"
    const cleanMessage = message.trim()

    await query(
      `
      INSERT INTO enquiries (id, name, email, phone, subject, message, read, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `,
      [
        id,
        cleanName,
        cleanEmail,
        cleanPhone,
        cleanSubject,
        cleanMessage,
        false,
        nowIso,
      ],
    )

    const enquiry = {
      id,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || "",
      subject: cleanSubject,
      message: cleanMessage,
      submittedAt: nowIso,
      read: false,
    }

    res.status(201).json({ success: true, enquiry })
  } catch {
    console.error("Error creating enquiry")
    res.status(500).json({ error: "Failed to submit enquiry." })
  }
})

/**
 * PATCH /api/enquiries/:id/read
 * Mark an enquiry as read by admin
 */

app.patch("/api/enquiries/:id/read", requireAdmin, async (req, res) => {
  const { id } = req.params

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (!uuidRegex.test(id))
    return res.status(400).json({ error: "Invalid ID format." })

  try {
    const { rowCount } = await query(
      "UPDATE enquiries SET read = true WHERE id = $1",
      [id],
    )
    if (rowCount === 0)
      return res.status(404).json({ error: "Enquiry not found." })
    res.json({ success: true })
  } catch {
    console.error("Error updating enquiry")
    res.status(500).json({ error: "Failed to update enquiry." })
  }
})

/**
 * DELETE /api/enquiries/:id
 * Delete an enquiry
 */

app.delete("/api/enquiries/:id", requireAdmin, async (req, res) => {
  const { id } = req.params

  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

  if (!uuidRegex.test(id))
    return res.status(400).json({ error: "Invalid ID format." })

  try {
    const { rows } = await query(
      "DELETE FROM enquiries WHERE id = $1 RETURNING name",
      [id],
    )
    if (rows.length === 0)
      return res.status(404).json({ error: "Enquiry not found." })

    res.json({ success: true, deleted: rows[0] })
  } catch {
    console.error("Error deleting enquiry")
    res.status(500).json({ error: "Failed to delete enquiry." })
  }
})

// ─── Gallery Routes ───────────────────────────────────────────────────────────

app.get("/api/gallery", async (_req, res) => {
  try {
    const { rows } = await query(
      "SELECT * FROM gallery ORDER BY created_at DESC",
    )
    const gallery = rows.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description || "",
      filename: r.image_key
        ? r.image_key.replace("sap-college/gallery/", "")
        : null,
      uploadedAt: r.created_at,
    }))
    res.json(gallery)
  } catch {
    console.error("Error fetching gallery")
    res.status(500).json({ error: "Failed to fetch gallery." })
  }
})

app.get("/api/gallery/:id", async (req, res) => {
  const { id } = req.params
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(id))
    return res.status(400).json({ error: "Invalid ID format." })

  try {
    const { rows } = await query("SELECT * FROM gallery WHERE id = $1", [id])
    if (rows.length === 0)
      return res.status(404).json({ error: "Gallery item not found." })

    const r = rows[0]
    res.json({
      id: r.id,
      title: r.title,
      description: r.description || "",
      filename: r.image_key
        ? r.image_key.replace("sap-college/gallery/", "")
        : null,
      uploadedAt: r.created_at,
    })
  } catch {
    console.error("Error fetching gallery item")
    res.status(500).json({ error: "Failed to fetch gallery item." })
  }
})

app.post(
  "/api/gallery",
  requireAdmin,
  galleryUpload.single("image"),
  async (req, res) => {
    try {
      const { title, description } = req.body

      if (!title || typeof title !== "string" || !title.trim()) {
        return res.status(400).json({ error: "Title is required." })
      }
      if (title.trim().length > 200) {
        return res.status(400).json({ error: "Title is too long." })
      }

      if (
        description &&
        (typeof description !== "string" || description.trim().length > 2000)
      ) {
        return res.status(400).json({ error: "Description is too long." })
      }

      if (!req.file) {
        return res.status(400).json({ error: "Image file is required." })
      }

      const { buffer } = req.file
      delete req.file.buffer
      if (buffer.length < 12) {
        return res
          .status(400)
          .json({ error: "Uploaded file is too small to be a valid image." })
      }

      const { mimetype } = req.file
      const isValidImage =
        (mimetype === "image/jpeg" && buffer.toString("hex", 0, 3) === "ffd8ff") ||
        (mimetype === "image/png" && buffer.toString("hex", 0, 8) === "89504e470d0a1a0a") ||
        (mimetype === "image/webp" &&
          buffer.toString("latin1", 0, 4) === "RIFF" &&
          buffer.toString("latin1", 8, 12) === "WEBP")

      if (!isValidImage) {
        return res
          .status(400)
          .json({ error: "Uploaded file is not a valid image format." })
      }

      const now = new Date().toISOString()
      const id = uuidv4()

      // Use UUID as public_id for Cloudinary
      const imageKey = `sap-college/gallery/${id}`

      await uploadImage(buffer, imageKey)

      try {
        await query(
          `
          INSERT INTO gallery (id, title, description, image_key, created_at)
          VALUES ($1, $2, $3, $4, $5)
        `,
          [
            id,
            title.trim(),
            description ? description.trim() : null,
            imageKey,
            now,
          ],
        )
      } catch (error) {
        console.error("Database insert error", { operation: "create gallery item" })
        await cleanupAfterInsertFailure(error, deleteImage, imageKey)
        return res.status(500).json({ error: "Failed to create gallery item." })
      }

      const galleryItem = {
        id,
        title: title.trim(),
        description: description ? description.trim() : "",
        filename: imageKey.replace("sap-college/gallery/", ""),
        uploadedAt: now,
      }

      res.status(201).json(galleryItem)
    } catch {
      console.error("Error creating gallery item")
      res.status(500).json({ error: "Failed to create gallery item." })
    }
  },
)

app.delete("/api/gallery/:id", requireAdmin, async (req, res) => {
  const { id } = req.params
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(id))
    return res.status(400).json({ error: "Invalid ID format." })

  try {
    const { rows } = await query(
      "DELETE FROM gallery WHERE id = $1 RETURNING image_key",
      [id],
    )
    if (rows.length === 0) {
      return res.status(404).json({ error: "Gallery item not found." })
    }

    await cleanupAsset(deleteImage, rows[0].image_key, "gallery item deleted")

    res.json({ success: true })
  } catch {
    console.error("Error deleting gallery item")
    res.status(500).json({ error: "Failed to delete gallery item." })
  }
})

// ─── Error Handler ────────────────────────────────────────────────────────────

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      if (err.field === "image") {
        return res
          .status(400)
          .json({ error: "File too large. Maximum size is 5 MB." })
      }
      return res
        .status(400)
        .json({ error: "File too large. Maximum size is 20 MB." })
    }
  }

  if (err instanceof UploadTypeError) {
    return res.status(400).json({ error: err.message })
  }
  if (err.type === "entity.too.large") {
    return res.status(400).json({ error: "Request body is too large." })
  }
  res.status(400).json({ error: "Invalid request body." })
})

// ─── Start ────────────────────────────────────────────────────────────────────

module.exports = app

if (require.main === module) app.listen(PORT, () => {
  console.log(`\n🎓 SAP College Notice Board Backend`)

  console.log(`   Running on http://localhost:${PORT}`)

  console.log(`   Notices API:   http://localhost:${PORT}/api/notices`)

  console.log(`   Enquiries API: http://localhost:${PORT}/api/enquiries`)
  console.log(`   Gallery API:   http://localhost:${PORT}/api/gallery`)

  console.log(`\n   Ready!\n`)
})
