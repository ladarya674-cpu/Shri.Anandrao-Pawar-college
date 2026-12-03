import { useState, useEffect, useRef } from "react"

import { Link } from "react-router"
import { isValidExportTimestamp } from "./enquiryTimestamp"
import { noticePdfUrl, pdfApiUrl } from "./pdfApi"

const ADMIN_SESSION_KEY = "sap-college-admin-session"

const ADMIN_TOKEN_KEY = "sap-college-admin-token"

const ADMIN_TAB_KEY = "sap-college-admin-tab"

const CATEGORIES = [
  "Admission",
  "Examination",
  "Academic",
  "Events & NSS",
  "Sports",
  "Scholarship",
  "Library",
  "General",
]

interface Notice {
  id: string
  title: string
  category: string
  important: boolean
  content: string
  filename: string | null
  originalName: string | null
  fileSize: string | null
  uploadedAt: string
}

interface GalleryItem {
  id: string
  title: string
  description: string
  filename: string
  originalName: string
  fileSize: string | null
  uploadedAt: string
}

interface Enquiry {
  id: string

  name: string

  email: string

  phone: string

  subject: string

  message: string

  submittedAt: string

  read: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function isMutationSuccess(value: unknown) {
  return isRecord(value) && value.success === true
}

async function validateMutation(
  response: Response,
  statuses: readonly number[],
  matches: (value: unknown) => boolean,
  failure: string,
  invalidResponse = `${failure} The server returned an unexpected response.`,
) {
  const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
  const isJson = mediaType === "application/json" || mediaType?.endsWith("+json")
  const payload: unknown = isJson ? await response.json().catch(() => null) : null
  if (!response.ok) {
    throw new Error(isRecord(payload) && hasText(payload.error) ? payload.error : failure)
  }
  if (!statuses.includes(response.status) || !matches(payload)) throw new Error(invalidResponse)
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",

    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
}

function formatDateShort(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
}

export default function Admin() {
  const [adminToken, setAdminToken] = useState(() =>
    sessionStorage.getItem(ADMIN_TOKEN_KEY),
  )

  const loggedIn = Boolean(adminToken)

  const [creds, setCreds] = useState({ username: "", password: "" })

  const [showPassword, setShowPassword] = useState(false)
  const [loginError, setLoginError] = useState("")

  const [loginSubmitting, setLoginSubmitting] = useState(false)

  // Tab: 'notices' | 'enquiries'

  const [activeTab, setActiveTab] =
    useState<"notices" | "enquiries" | "gallery">(() => {
      const saved = sessionStorage.getItem(ADMIN_TAB_KEY)
      if (saved === "enquiries" || saved === "gallery") return saved
      return "notices"
    })

  const changeTab = (tab: "notices" | "enquiries" | "gallery") => {
    sessionStorage.setItem(ADMIN_TAB_KEY, tab)

    setActiveTab(tab)
  }

  // ── Notices state ───────────────────────────────────────────────────────────

  const [notices, setNotices] = useState<Notice[]>([])

  const [noticesLoading, setNoticesLoading] = useState(false)

  const [noticesError, setNoticesError] = useState("")

  const [showAddForm, setShowAddForm] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const pendingMutations = useRef(new Map<string, AbortSignal>())
  const pdfDraft = useRef<{ file: File; fields: string; key: string } | null>(null)

  const [form, setForm] = useState({
    title: "",
    category: "Admission",
    important: false,
    content: "",
  })

  const [pdfFile, setPdfFile] = useState<File | null>(null)

  const [pdfError, setPdfError] = useState("")

  const fileInputRef = useRef<HTMLInputElement>(null)

  // ── Enquiries state ─────────────────────────────────────────────────────────

  const [enquiries, setEnquiries] = useState<Enquiry[]>([])

  const [enquiriesLoading, setEnquiriesLoading] = useState(true)

  const [enquiriesError, setEnquiriesError] = useState("")
  const [markReadError, setMarkReadError] = useState("")
  const [deleteEnquiryError, setDeleteEnquiryError] = useState("")
  const enquiriesRequest = useRef<AbortController | null>(null)
  const noticesRequest = useRef<AbortController | null>(null)
  const galleryRequest = useRef<AbortController | null>(null)
  const adminRequests = useRef<AbortController | null>(null)
  const loginRequest = useRef<AbortController | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState("")
  const exportRequest = useRef<AbortController | null>(null)

  const isCurrentSession = (token: string, signal: AbortSignal) =>
    !signal.aborted && sessionStorage.getItem(ADMIN_TOKEN_KEY) === token

  const expireSession = (token: string, signal: AbortSignal) => {
    if (!isCurrentSession(token, signal)) return
    handleLogout()
    setLoginError("Your admin session has expired. Please sign in again.")
  }

  const cancelAdminRequests = () => {
    for (const request of [
      enquiriesRequest, noticesRequest, galleryRequest, exportRequest, adminRequests, loginRequest,
    ]) {
      request.current?.abort()
      request.current = null
    }
    pendingMutations.current.clear()
  }

  const getAdminSignal = (token: string) => {
    if (sessionStorage.getItem(ADMIN_TOKEN_KEY) !== token) return
    return (adminRequests.current ??= new AbortController()).signal
  }

  const beginMutation = (key: string, signal: AbortSignal, confirmation?: string) => {
    if (pendingMutations.current.has(key) || (confirmation && !confirm(confirmation))) return
    pendingMutations.current.set(key, signal)
    return () => {
      if (pendingMutations.current.get(key) === signal) pendingMutations.current.delete(key)
    }
  }

  const exportEnquiries = async () => {
    const token = adminToken
    if (!token || exportRequest.current) return
    const request = new AbortController()
    exportRequest.current = request
    setExporting(true)
    setExportMessage("")
    try {
      const response = await adminFetch(token, "/api/enquiries", { cache: "no-store", signal: request.signal })
      if (!isCurrentSession(token, request.signal)) return
      if (!response.ok) throw new Error(`Could not fetch enquiries (HTTP ${response.status}).`)
      const records: unknown = await response.json().catch(() => null)
      if (!isCurrentSession(token, request.signal)) return
      if (!Array.isArray(records) || !records.every(row =>
        row && ["name", "email", "phone", "subject", "message", "submittedAt"].every(key => typeof row[key] === "string") &&
        typeof row.read === "boolean" &&
        isValidExportTimestamp(row.submittedAt)
      )) throw new Error("The server returned invalid enquiry data.")
      if (!records.length) {
        setExportMessage("No enquiries to export.")
        return
      }
      const XLSX = await import("xlsx")
      if (!isCurrentSession(token, request.signal)) return
      const indiaClock = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
      })
      const rows = records.map(row => {
        const parts = Object.fromEntries(indiaClock.formatToParts(new Date(row.submittedAt)).map(p => [p.type, p.value]))
        const wallTime = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
        const dateCell = { t: "n", v: (wallTime - Date.UTC(1899, 11, 30)) / 86400000, z: "dd mmm yyyy hh:mm" }
        return [...[row.name, row.email, row.phone, row.subject, row.message].map(v => ({ t: "s", v })),
          dateCell, row.read ? "Read" : "Unread"]
      })
      const sheet = XLSX.utils.aoa_to_sheet([
        ["Student Name", "Email", "Phone", "Subject", "Message", "Submitted At (IST)", "Status"], ...rows,
      ])
      sheet["!cols"] = [24, 32, 16, 30, 60, 24, 12].map(wch => ({ wch }))
      const book = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(book, sheet, "Student Enquiries")
      const today = indiaClock.format(new Date()).slice(0, 10)
      if (isCurrentSession(token, request.signal)) {
        XLSX.writeFileXLSX(book, `Student_Enquiries_${today}.xlsx`)
      }
    } catch (error) {
      if (isCurrentSession(token, request.signal)) {
        setExportMessage(error instanceof Error ? `Export failed. ${error.message}` : "Export failed. Please try again.")
      }
    } finally {
      if (exportRequest.current === request) {
        exportRequest.current = null
        if (isCurrentSession(token, request.signal)) setExporting(false)
      }
    }
  }

  const [expandedEnquiry, setExpandedEnquiry] = useState<string | null>(null)

  const adminFetch = async (token: string, input: RequestInfo | URL, init: RequestInit & { signal: AbortSignal }) => {
    const headers = new Headers(init.headers)
    headers.set("Authorization", `Bearer ${token}`)
    const response = await fetch(input, { ...init, headers })
    if (response.status === 401) expireSession(token, init.signal)
    return response
  }

  // ── Gallery state ───────────────────────────────────────────────────────────
  const [gallery, setGallery] = useState<GalleryItem[]>([])
  const [galleryLoading, setGalleryLoading] = useState(false)
  const [galleryError, setGalleryError] = useState("")
  const [showAddGalleryForm, setShowAddGalleryForm] = useState(false)
  const [gallerySubmitting, setGallerySubmitting] = useState(false)
  const [galleryForm, setGalleryForm] = useState({ title: "", description: "" })
  const [galleryImage, setGalleryImage] = useState<File | null>(null)
  const [galleryImageError, setGalleryImageError] = useState("")
  const galleryInputRef = useRef<HTMLInputElement>(null)

  // ── Data fetchers ───────────────────────────────────────────────────────────

  const fetchNotices = async () => {
    const token = adminToken
    if (!token || sessionStorage.getItem(ADMIN_TOKEN_KEY) !== token) return
    noticesRequest.current?.abort()
    const request = new AbortController()
    noticesRequest.current = request
    const { signal } = request
    setNoticesLoading(true)
    setNoticesError("")

    try {
      const res = await adminFetch(token, "/api/notices", { signal })
      if (!isCurrentSession(token, signal)) return

      if (!res.ok) throw new Error("Server error: " + res.status)

      const notices = await res.json()
      if (isCurrentSession(token, signal)) setNotices(notices)
    } catch {
      if (!isCurrentSession(token, signal)) return
      setNoticesError(
        "Could not connect to backend. Make sure the server is running:\n  node backend/server.js",
      )
    } finally {
      if (noticesRequest.current === request) {
        noticesRequest.current = null
        if (isCurrentSession(token, signal)) setNoticesLoading(false)
      }
    }
  }

  const fetchEnquiries = async () => {
    const token = adminToken
    if (!token) return
    enquiriesRequest.current?.abort()
    const request = new AbortController()
    enquiriesRequest.current = request
    setEnquiriesLoading(true)
    setEnquiriesError("")
    setMarkReadError("")
    setDeleteEnquiryError("")

    try {
      const res = await adminFetch(token, "/api/enquiries", { signal: request.signal })
      if (!isCurrentSession(token, request.signal)) return

      if (!res.ok) {
        setEnquiriesError(`Could not load enquiries (HTTP ${res.status}).`)
        return
      }

      const data: unknown = await res.json().catch(() => null)
      if (!isCurrentSession(token, request.signal)) return

      if (!Array.isArray(data) || !data.every(row =>
        row && ["id", "name", "email", "phone", "subject", "message", "submittedAt"]
          .every(key => typeof row[key] === "string") &&
        typeof row.read === "boolean" && Number.isFinite(Date.parse(row.submittedAt))
      )) {
        setEnquiriesError("The server returned invalid enquiry data.")
        return
      }
      setEnquiries(data)
    } catch {
      if (isCurrentSession(token, request.signal)) {
        setEnquiriesError("Could not reach the server to load enquiries.")
      }
    } finally {
      if (enquiriesRequest.current === request) {
        enquiriesRequest.current = null
        if (isCurrentSession(token, request.signal)) setEnquiriesLoading(false)
      }
    }
  }

  const fetchGallery = async () => {
    const token = adminToken
    if (!token || sessionStorage.getItem(ADMIN_TOKEN_KEY) !== token) return
    galleryRequest.current?.abort()
    const request = new AbortController()
    galleryRequest.current = request
    const { signal } = request
    setGalleryLoading(true)
    setGalleryError("")
    try {
      const res = await fetch("/api/gallery", { signal })
      if (!isCurrentSession(token, signal)) return
      if (!res.ok) throw new Error("Server error: " + res.status)
      const gallery = await res.json()
      if (isCurrentSession(token, signal)) setGallery(gallery)
    } catch {
      if (isCurrentSession(token, signal)) setGalleryError("Could not load gallery.")
    } finally {
      if (galleryRequest.current === request) {
        galleryRequest.current = null
        if (isCurrentSession(token, signal)) setGalleryLoading(false)
      }
    }
  }

  useEffect(() => {
    if (loggedIn) {
      fetchNotices()
      fetchEnquiries()
      fetchGallery()
    }
    return cancelAdminRequests
  }, [loggedIn])

  // ── Login ───────────────────────────────────────────────────────────────────

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (sessionStorage.getItem(ADMIN_TOKEN_KEY)) return
    loginRequest.current?.abort()
    const request = new AbortController()
    loginRequest.current = request
    const canCompleteLogin = () =>
      !request.signal.aborted && !sessionStorage.getItem(ADMIN_TOKEN_KEY)

    setLoginSubmitting(true)

    setLoginError("")

    try {
      const res = await fetch("/api/admin/login", {
        method: "POST",
        signal: request.signal,

        headers: { "Content-Type": "application/json" },

        body: JSON.stringify(creds),
      })

      const data = await res.json()
      if (!canCompleteLogin()) return

      if (!res.ok)
        throw new Error(data.error || "Invalid username or password.")

      if (typeof data?.token !== "string" || !data.token.trim()) {
        throw new Error("The server returned an invalid sign-in response. Please try again.")
      }

      sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token)

      sessionStorage.setItem(ADMIN_SESSION_KEY, "active")

      setAdminToken(data.token)
    } catch (error: unknown) {
      if (!canCompleteLogin()) return
      setLoginError(
        error instanceof Error
          ? error.message
          : "Unable to sign in. Please try again.",
      )
    } finally {
      if (loginRequest.current === request) {
        loginRequest.current = null
        if (!request.signal.aborted) setLoginSubmitting(false)
      }
    }
  }

  const handleLogout = () => {
    cancelAdminRequests()
    setSubmitting(false)
    setGallerySubmitting(false)
    setExporting(false)
    setExportMessage("")
    setMarkReadError("")
    setDeleteEnquiryError("")
    setEnquiries([])
    setExpandedEnquiry(null)
    setEnquiriesLoading(true)
    setEnquiriesError("")
    sessionStorage.removeItem(ADMIN_SESSION_KEY)

    sessionStorage.removeItem(ADMIN_TOKEN_KEY)

    setAdminToken(null)
  }

  // ── Notice: PDF select ──────────────────────────────────────────────────────

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null

    setPdfError("")

    if (file) {
      if (file.type !== "application/pdf") {
        setPdfError("Only PDF files are allowed.")
        setPdfFile(null)
        e.target.value = ""
        return
      }

      if (file.size > 20 * 1024 * 1024) {
        setPdfError("File too large. Max 20 MiB.")
        setPdfFile(null)
        e.target.value = ""
        return
      }
    }

    setPdfFile(file)
  }

  // ── Notice: Publish ─────────────────────────────────────────────────────────

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()

    const token = adminToken
    const signal = token && getAdminSignal(token)
    if (!token || !signal || !form.title.trim()) return
    const finish = beginMutation("publish-notice", signal)
    if (!finish) return

    setSubmitting(true)
    setNoticesError("")

    try {
      const fd = new FormData()

      fd.append("title", form.title.trim())

      fd.append("category", form.category)

      fd.append("important", String(form.important))

      fd.append("content", form.content.trim())

      const headers = new Headers()
      if (pdfFile) {
        const fields = JSON.stringify([...fd])
        if (pdfDraft.current?.file !== pdfFile || pdfDraft.current.fields !== fields) {
          pdfDraft.current = { file: pdfFile, fields, key: crypto.randomUUID() }
        }
        headers.set("Idempotency-Key", pdfDraft.current.key)
        fd.append("pdf", pdfFile)
      }

      const url = pdfFile ? pdfApiUrl("/api/notices") : "/api/notices"
      const res = await adminFetch(token, url, {
        method: "POST", body: fd, signal, headers, redirect: pdfFile ? "error" : undefined,
      }).catch(error => {
        if (!pdfFile || signal.aborted) throw error
        throw new Error("Could not confirm publishing. Retry the same PDF draft.")
      })
      if (!isCurrentSession(token, signal)) return
      await validateMutation(res, pdfFile ? [200, 201] : [201],
        notice => isRecord(notice) && hasText(notice.id) &&
          hasText(notice.title) && hasText(notice.category) &&
          typeof notice.important === "boolean" && typeof notice.content === "string" &&
          hasText(notice.uploadedAt) &&
          (pdfFile ? hasText(notice.filename) : notice.filename === null),
        `Could not publish notice (HTTP ${res.status}).`,
        pdfFile ? "Could not confirm publishing. Retry the same PDF draft." :
          "Could not confirm publishing. The server returned an unexpected response.",
      )
      if (!isCurrentSession(token, signal)) return

      await fetchNotices()
      if (!isCurrentSession(token, signal)) return

      setForm({
        title: "",
        category: "Admission",
        important: false,
        content: "",
      })

      setPdfFile(null)
      pdfDraft.current = null
      if (fileInputRef.current) fileInputRef.current.value = ""

      setShowAddForm(false)
    } catch (e: unknown) {
      if (!isCurrentSession(token, signal)) return
      setNoticesError(
        e instanceof Error ? e.message : "Failed to publish notice.",
      )
    } finally {
      finish()
      if (isCurrentSession(token, signal)) setSubmitting(false)
    }
  }

  // ── Notice: Delete ──────────────────────────────────────────────────────────

  const handleDeleteNotice = async (id: string) => {
    const token = adminToken
    const signal = token && getAdminSignal(token)
    if (!token || !signal) return
    const finish = beginMutation(`delete-notice:${id}`, signal, "Delete this notice and its PDF?")
    if (!finish) return

    try {
      const res = await adminFetch(token, `/api/notices/${id}`, { method: "DELETE", signal })
      if (!isCurrentSession(token, signal)) return

      await validateMutation(res, [200], isMutationSuccess, "Delete failed")
      if (!isCurrentSession(token, signal)) return

      setNotices((prev) => prev.filter((n) => n.id !== id))
      if (noticesRequest.current) void fetchNotices()
    } catch (e: unknown) {
      if (isCurrentSession(token, signal)) {
        setNoticesError(e instanceof Error ? e.message : "Delete failed.")
      }
    } finally {
      finish()
    }
  }

  // ── Gallery: Image select ───────────────────────────────────────────────────
  const handleGalleryFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    setGalleryImageError("")

    if (file) {
      const allowedMime = ["image/jpeg", "image/png", "image/webp"]
      if (!allowedMime.includes(file.type)) {
        setGalleryImageError("Only JPEG, PNG, and WebP images are allowed.")
        setGalleryImage(null)
        e.target.value = ""
        return
      }
      if (file.size > 5 * 1024 * 1024) {
        setGalleryImageError("File too large. Max 5 MB.")
        setGalleryImage(null)
        e.target.value = ""
        return
      }
    }
    setGalleryImage(file)
  }

  // ── Gallery: Publish ────────────────────────────────────────────────────────
  const handleAddGallery = async (e: React.FormEvent) => {
    e.preventDefault()
    const token = adminToken
    const signal = token && getAdminSignal(token)
    if (!token || !signal || !galleryForm.title.trim() || !galleryImage) return
    const finish = beginMutation("upload-gallery", signal)
    if (!finish) return

    setGallerySubmitting(true)
    setGalleryError("")

    try {
      const fd = new FormData()
      fd.append("title", galleryForm.title.trim())
      fd.append("description", galleryForm.description.trim())
      fd.append("image", galleryImage)

      const res = await adminFetch(token, "/api/gallery", { method: "POST", body: fd, signal })
      if (!isCurrentSession(token, signal)) return
      await validateMutation(res, [201], item => isRecord(item) && hasText(item.id) &&
        hasText(item.title) && typeof item.description === "string" &&
        hasText(item.filename) && hasText(item.uploadedAt), "Failed to publish photo.")
      if (!isCurrentSession(token, signal)) return

      await fetchGallery()
      if (!isCurrentSession(token, signal)) return
      setGalleryForm({ title: "", description: "" })
      setGalleryImage(null)
      if (galleryInputRef.current) galleryInputRef.current.value = ""
      setShowAddGalleryForm(false)
    } catch (e: unknown) {
      if (!isCurrentSession(token, signal)) return
      setGalleryError(
        e instanceof Error ? e.message : "Failed to publish photo.",
      )
    } finally {
      finish()
      if (isCurrentSession(token, signal)) setGallerySubmitting(false)
    }
  }

  // ── Gallery: Delete ─────────────────────────────────────────────────────────
  const handleDeleteGallery = async (id: string) => {
    const token = adminToken
    const signal = token && getAdminSignal(token)
    if (!token || !signal) return
    const finish = beginMutation(`delete-gallery:${id}`, signal, "Delete this gallery photo permanently?")
    if (!finish) return

    try {
      const res = await adminFetch(token, `/api/gallery/${id}`, { method: "DELETE", signal })
      if (!isCurrentSession(token, signal)) return
      await validateMutation(res, [200], isMutationSuccess, "Delete failed")
      if (!isCurrentSession(token, signal)) return
      setGallery((prev) => prev.filter((g) => g.id !== id))
      if (galleryRequest.current) void fetchGallery()
    } catch (e: unknown) {
      if (isCurrentSession(token, signal)) {
        setGalleryError(e instanceof Error ? e.message : "Delete failed.")
      }
    } finally {
      finish()
    }
  }

  // ── Enquiry: Mark as read ───────────────────────────────────────────────────

  const handleMarkRead = async (id: string) => {
    const token = adminToken
    const signal = token && getAdminSignal(token)
    if (!token || !signal) return
    const finish = beginMutation(`read-enquiry:${id}`, signal)
    if (!finish) return
    setMarkReadError("")
    try {
      const res = await adminFetch(token, `/api/enquiries/${id}/read`, { method: "PATCH", signal })
      if (!isCurrentSession(token, signal)) return
      await validateMutation(res, [200], isMutationSuccess, `Could not mark the enquiry as read (HTTP ${res.status}).`)
      if (!isCurrentSession(token, signal)) return

      setEnquiries((prev) =>
        prev.map((e) => (e.id === id ? { ...e, read: true } : e)),
      )
      // A GET already in flight may hold the snapshot from before this PATCH.
      if (enquiriesRequest.current) void fetchEnquiries()
    } catch (error) {
      if (isCurrentSession(token, signal)) {
        setMarkReadError(error instanceof TypeError || !(error instanceof Error)
          ? "Could not reach the server to mark the enquiry as read." : error.message)
      }
    } finally {
      finish()
    }
  }

  // ── Enquiry: Delete ─────────────────────────────────────────────────────────

  const handleDeleteEnquiry = async (id: string) => {
    const token = adminToken
    const signal = token && getAdminSignal(token)
    if (!token || !signal) return
    const finish = beginMutation(`delete-enquiry:${id}`, signal, "Delete this enquiry permanently?")
    if (!finish) return
    setDeleteEnquiryError("")

    try {
      const res = await adminFetch(token, `/api/enquiries/${id}`, { method: "DELETE", signal })
      if (!isCurrentSession(token, signal)) return
      await validateMutation(res, [200], value => isRecord(value) && value.success === true &&
        isRecord(value.deleted) && typeof value.deleted.name === "string", "Delete failed")
      if (!isCurrentSession(token, signal)) return

      setExpandedEnquiry((current) => (current === id ? null : current))

      changeTab("enquiries")
      await fetchEnquiries()
    } catch (e: unknown) {
      if (isCurrentSession(token, signal)) {
        setDeleteEnquiryError(e instanceof Error ? e.message : "Delete failed.")
      }
    } finally {
      finish()
    }
  }

  // ── Enquiry: Expand + auto-mark read ───────────────────────────────────────

  const handleExpandEnquiry = async (enq: Enquiry) => {
    if (expandedEnquiry === enq.id) {
      setExpandedEnquiry(null)
      return
    }

    setExpandedEnquiry(enq.id)

    if (!enq.read) await handleMarkRead(enq.id)
  }

  const unreadCount = enquiries.filter((e) => !e.read).length

  // ── Login Screen ─────────────────────────────────────────────────────────────

  if (!loggedIn) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center px-4 py-12 bg-slate-50">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-md text-white font-bold text-2xl"
              style={{ backgroundColor: "#1e3764" }}
            >
              <span style={{ fontFamily: "Fraunces, Georgia, serif" }}>
                SAP
              </span>
            </div>
            <h1
              className="text-2xl sm:text-3xl font-bold mb-1"
              style={{
                fontFamily: "Fraunces, Georgia, serif",
                color: "#1e3764",
              }}
            >
              Admin Portal
            </h1>
            <p className="text-slate-500 text-xs sm:text-sm">
              Shri. Anandrao Pawar Mahavidyalaya
            </p>
          </div>
          <form
            onSubmit={handleLogin}
            className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4"
          >
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                Username
              </label>
              <input
                type="text"
                required
                value={creds.username}
                onChange={(e) =>
                  setCreds({ ...creds, username: e.target.value })
                }
                placeholder="admin"
                className="w-full border border-slate-300 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#e07b00] focus:border-transparent transition-all"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={creds.password}
                  onChange={(e) =>
                    setCreds({ ...creds, password: e.target.value })
                  }
                  placeholder="••••••••"
                  className="w-full border border-slate-300 rounded-xl pl-4 pr-12 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#e07b00] focus:border-transparent transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-slate-500 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-[#e07b00]"
                >
                  <svg
                    aria-hidden="true"
                    className="size-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {showPassword ? (
                      <>
                        <path d="M3 3l18 18" />
                        <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                        <path d="M6.7 6.7A14.8 14.8 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.3-1.7M10 5.2a10 10 0 0 1 2-.2c6.4 0 10 7 10 7a15 15 0 0 1-2.2 3" />
                      </>
                    ) : (
                      <>
                        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                      </>
                    )}
                  </svg>
                </button>
              </div>
            </div>
            {loginError && (
              <div className="bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 text-red-700 text-xs font-medium">
                {loginError}
              </div>
            )}
            <button
              type="submit"
              disabled={loginSubmitting}
              className="w-full py-3 text-white font-semibold rounded-xl text-sm transition-all shadow-md disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ backgroundColor: "#e07b00" }}
              onMouseEnter={(e) =>
                (e.currentTarget.style.backgroundColor = "#c06800")
              }
              onMouseLeave={(e) =>
                (e.currentTarget.style.backgroundColor = "#e07b00")
              }
            >
              {loginSubmitting ? "Signing in..." : "Sign In to Dashboard"}
            </button>
          </form>
        </div>
      </div>
    )
  }

  // ── Dashboard ─────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Topbar */}
      <div
        className="text-white px-4 sm:px-6 py-4 flex items-center justify-between shadow-sm"
        style={{ backgroundColor: "#1e3764" }}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-900 font-bold flex items-center justify-center text-xs">
            SAP
          </div>
          <div>
            <h1
              className="font-bold text-base sm:text-lg"
              style={{ fontFamily: "Fraunces, Georgia, serif" }}
            >
              Admin Management Portal
            </h1>
            <p className="text-blue-200 text-xs hidden sm:block">
              Shri. Anandrao Pawar Mahavidyalaya, Chiplun
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/notices"
            className="text-xs text-amber-300 hover:text-white px-3 py-1.5 rounded-lg bg-white/10 hidden sm:inline-block"
          >
            Preview Public Board
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="text-xs border border-white/30 px-3 py-1.5 rounded-lg hover:bg-white/10 transition-colors font-semibold"
          >
            Sign Out
          </button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10">
        {/* Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
          {[
            { val: notices.length, label: "Active Notices", icon: "📋" },

            {
              val: notices.filter((n) => n.important).length,
              label: "Urgent Notices",
              icon: "⚠️",
            },

            {
              val: notices.filter((n) => n.filename).length,
              label: "PDF Attachments",
              icon: "📄",
            },
            {
              val: gallery.length,
              label: "Gallery Photos",
              icon: "🖼️",
            },
            {
              val: unreadCount,
              label: "Unread Enquiries",
              icon: "📬",
              highlight: unreadCount > 0,
            },
          ].map((s) => (
            <div
              key={s.label}
              className={`bg-white border rounded-2xl p-4 sm:p-5 shadow-sm flex items-center gap-3.5 ${
                (s as { highlight?: boolean }).highlight
                  ? "border-amber-400 bg-amber-50/40"
                  : "border-slate-200"
              }`}
            >
              <span className="text-2xl sm:text-3xl">{s.icon}</span>
              <div>
                <p
                  className="font-bold text-xl sm:text-2xl text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  {s.val}
                </p>
                <p className="text-slate-500 text-xs font-medium">{s.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Tab Switcher */}
        <div className="flex gap-2 mb-6 bg-white border border-slate-200 rounded-2xl p-1.5 shadow-sm w-fit">
          <button
            onClick={() => changeTab("notices")}
            className={`px-5 py-2 rounded-xl text-sm font-semibold transition-all ${
              activeTab === "notices"
                ? "text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
            style={{
              backgroundColor:
                activeTab === "notices" ? "#1e3764" : "transparent",
            }}
          >
            📋 Notice Board
          </button>
          <button
            onClick={() => changeTab("enquiries")}
            className={`px-5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
              activeTab === "enquiries"
                ? "text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
            style={{
              backgroundColor:
                activeTab === "enquiries" ? "#1e3764" : "transparent",
            }}
          >
            📬 Student Enquiries
            {unreadCount > 0 && (
              <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            onClick={() => changeTab("gallery")}
            className={`px-5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 ${
              activeTab === "gallery"
                ? "text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100"
            }`}
            style={{
              backgroundColor:
                activeTab === "gallery" ? "#1e3764" : "transparent",
            }}
          >
            🖼️ Photo Gallery
          </button>
        </div>

        {/* ── NOTICES TAB ─────────────────────────────────────────────────────── */}
        {activeTab === "notices" && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 border-b border-slate-200 gap-3"
              style={{ backgroundColor: "#f8fafc" }}
            >
              <div>
                <h2
                  className="font-bold text-base sm:text-lg text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  Notice Board Management
                </h2>
                <p className="text-xs text-slate-500">
                  Publish, update, or remove student circulars. PDFs are stored
                  on the server.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchNotices}
                  className="text-xs px-3 py-2 border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors font-medium text-slate-600"
                  title="Refresh"
                >
                  🔄 Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddForm(!showAddForm)}
                  className="text-xs px-4 py-2 text-white rounded-xl font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
                  style={{ backgroundColor: "#e07b00" }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.backgroundColor = "#c06800")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.backgroundColor = "#e07b00")
                  }
                >
                  {showAddForm ? "✕ Close Form" : "+ Publish New Notice"}
                </button>
              </div>
            </div>

            {/* Add Form */}
            {showAddForm && (
              <form
                onSubmit={handleAdd}
                className="p-6 bg-amber-50/50 border-b border-amber-200 space-y-4"
              >
                <h3 className="font-bold text-sm text-[#1e3764]">
                  Create Official Notice Circular
                </h3>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Notice Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) =>
                      setForm({ ...form, title: e.target.value })
                    }
                    placeholder="Enter circular title..."
                    className="w-full border border-slate-300 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#e07b00] focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Notice Description
                  </label>
                  <textarea
                    value={form.content}
                    onChange={(e) =>
                      setForm({ ...form, content: e.target.value })
                    }
                    placeholder="Brief description..."
                    rows={3}
                    className="w-full border border-slate-300 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#e07b00] focus:border-transparent resize-none"
                  />
                </div>
                {/* PDF Upload */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Attach PDF{" "}
                    <span className="text-slate-400 font-normal">
                      (optional, max 20 MiB)
                    </span>
                  </label>
                  <div
                    className="border-2 border-dashed border-slate-300 rounded-xl p-4 bg-white hover:border-[#e07b00] transition-colors cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    {pdfFile ? (
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">📄</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-800 truncate">
                            {pdfFile.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {(pdfFile.size / 1024).toFixed(0)} KB · PDF
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setPdfFile(null)
                            if (fileInputRef.current)
                              fileInputRef.current.value = ""
                          }}
                          className="text-xs text-red-500 hover:text-red-700 font-semibold px-2 py-1 rounded-lg hover:bg-red-50"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="text-center">
                        <span className="text-3xl block mb-1">📁</span>
                        <p className="text-sm font-medium text-slate-600">
                          Click to select PDF file
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Only .pdf · Max 20 MB
                        </p>
                      </div>
                    )}
                  </div>
                  {pdfError && (
                    <p className="text-xs text-red-600 mt-1.5 font-medium">
                      {pdfError}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 items-center">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Category
                    </label>
                    <select
                      value={form.category}
                      onChange={(e) =>
                        setForm({ ...form, category: e.target.value })
                      }
                      className="border border-slate-300 rounded-xl px-3 py-2 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#e07b00]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer bg-white px-3 py-2 rounded-xl border border-slate-200 self-end">
                    <input
                      type="checkbox"
                      checked={form.important}
                      onChange={(e) =>
                        setForm({ ...form, important: e.target.checked })
                      }
                      className="rounded"
                    />
                    Mark as Urgent / Important
                  </label>
                  <div className="flex gap-2 ml-auto w-full sm:w-auto self-end">
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="flex-1 sm:flex-none text-xs px-4 py-2 border border-slate-300 rounded-xl hover:bg-white transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 sm:flex-none text-xs px-5 py-2 text-white font-semibold rounded-xl transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2 justify-center"
                      style={{ backgroundColor: "#1e3764" }}
                    >
                      {submitting ? (
                        <>
                          <span className="animate-spin inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full" />
                          Uploading...
                        </>
                      ) : (
                        "Publish Notice"
                      )}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {noticesError && (
              <div className="mx-6 my-4 bg-red-50 border border-red-200 rounded-xl p-3 text-red-700 text-xs whitespace-pre-line">
                <span className="font-bold">⚠️ </span>
                {noticesError}
              </div>
            )}

            {noticesLoading ? (
              <div className="p-12 text-center text-slate-400">
                <div className="animate-spin inline-block w-8 h-8 border-4 border-slate-200 border-t-[#1e3764] rounded-full mb-3" />
                <p className="text-sm font-medium">Loading notices...</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {notices.length === 0 && (
                  <div className="p-12 text-center text-slate-400">
                    <span className="text-4xl block mb-2">📭</span>
                    <p className="text-sm font-semibold text-slate-600">
                      No notices yet.
                    </p>
                    <p className="text-xs mt-1">
                      Click "+ Publish New Notice" to add the first one.
                    </p>
                  </div>
                )}
                {notices.map((n) => (
                  <div
                    key={n.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:px-6 sm:py-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center text-white text-xs font-bold"
                        style={{
                          backgroundColor: n.important ? "#e07b00" : "#1e3764",
                        }}
                      >
                        {new Date(n.uploadedAt)
                          .getDate()
                          .toString()
                          .padStart(2, "0")}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap mb-0.5">
                          <span
                            className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                            style={{
                              backgroundColor: "#fff3e0",
                              color: "#c06800",
                            }}
                          >
                            {n.category}
                          </span>
                          {n.important && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                              Important
                            </span>
                          )}
                          {n.filename && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                              📄 PDF
                            </span>
                          )}
                          <span className="text-xs text-slate-400">
                            {formatDateShort(n.uploadedAt)}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-800 truncate">
                          {n.title}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Uploaded: {formatDateTime(n.uploadedAt)}
                          {n.fileSize && (
                            <span className="ml-2 text-blue-500">
                              · {n.fileSize}
                            </span>
                          )}
                        </p>
                        {n.originalName && (
                          <p className="mt-0.5 break-all text-xs text-slate-500">
                            {n.originalName}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                      {n.filename && (
                        <a
                          href={noticePdfUrl(n.filename)}
                          className="text-xs text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1"
                        >
                          Download PDF
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteNotice(n.id)}
                        className="text-xs text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1"
                      >
                        <span>🗑</span> Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── ENQUIRIES TAB ────────────────────────────────────────────────────── */}
        {activeTab === "enquiries" && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 border-b border-slate-200 gap-3"
              style={{ backgroundColor: "#f8fafc" }}
            >
              <div>
                <h2
                  className="font-bold text-base sm:text-lg text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  Student Enquiries
                </h2>
                <p className="text-xs text-slate-500">
                  All contact form submissions from students. Unread messages
                  are highlighted.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchEnquiries}
                  className="text-xs px-3 py-2 border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors font-medium text-slate-600"
                >
                  🔄 Refresh
                </button>
                <button type="button" onClick={exportEnquiries} disabled={exporting}
                  className="text-xs px-3 py-2 border border-slate-300 rounded-xl hover:bg-slate-50 font-medium text-slate-600 disabled:opacity-50">
                  {exporting ? "Exporting…" : "Export to Excel"}
                </button>
                {unreadCount > 0 && (
                  <span className="text-xs font-bold px-3 py-2 rounded-xl bg-red-100 text-red-700">
                    {unreadCount} unread
                  </span>
                )}
              </div>
            </div>

            {exportMessage && <p role="status" className="mx-6 my-4 text-sm">{exportMessage}</p>}
            {markReadError && (
              <p role="alert" className="mx-6 my-4 text-sm text-red-700">{markReadError}</p>
            )}
            {deleteEnquiryError && (
              <p role="alert" className="mx-6 my-4 text-sm text-red-700">{deleteEnquiryError}</p>
            )}
            {enquiriesLoading ? (
              <div className="p-12 text-center text-slate-400">
                <div className="animate-spin inline-block w-8 h-8 border-4 border-slate-200 border-t-[#1e3764] rounded-full mb-3" />
                <p className="text-sm font-medium">Loading enquiries...</p>
              </div>
            ) : enquiriesError ? (
              <div className="mx-6 my-4 flex items-center justify-between gap-3 bg-red-50 border border-red-200 rounded-xl p-3 text-red-700 text-xs">
                <p role="alert">{enquiriesError}</p>
                <button type="button" onClick={fetchEnquiries}
                  className="shrink-0 rounded-lg border border-red-200 px-3 py-2 font-semibold hover:bg-red-100">
                  Retry
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {enquiries.length === 0 && (
                  <div className="p-12 text-center text-slate-400">
                    <span className="text-4xl block mb-2">📭</span>
                    <p className="text-sm font-semibold text-slate-600">
                      No enquiries yet.
                    </p>
                    <p className="text-xs mt-1">
                      Student submissions from the Contact page will appear
                      here.
                    </p>
                  </div>
                )}
                {enquiries.map((enq) => (
                  <div
                    key={enq.id}
                    className={`transition-colors ${
                      !enq.read ? "bg-blue-50/40" : "hover:bg-slate-50"
                    }`}
                  >
                    {/* Enquiry Row */}
                    <div
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:px-6 sm:py-4 cursor-pointer"
                      onClick={() => handleExpandEnquiry(enq)}
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        {/* Avatar */}
                        <div
                          className="w-10 h-10 rounded-xl flex-shrink-0 flex items-center justify-center text-white text-sm font-bold"
                          style={{
                            backgroundColor: !enq.read ? "#1e3764" : "#64748b",
                          }}
                        >
                          {enq.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap mb-0.5">
                            {!enq.read && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                                NEW
                              </span>
                            )}
                            <span
                              className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                              style={{
                                backgroundColor: "#fff3e0",
                                color: "#c06800",
                              }}
                            >
                              {enq.subject.length > 30
                                ? enq.subject.slice(0, 30) + "…"
                                : enq.subject}
                            </span>
                            <span className="text-xs text-slate-400">
                              {formatDateTime(enq.submittedAt)}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-slate-800">
                            {enq.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            📧 {enq.email}
                            {enq.phone && (
                              <span className="ml-3">📞 {enq.phone}</span>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                        <span className="text-xs text-slate-400">
                          {expandedEnquiry === enq.id ? "▲" : "▼"}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            void handleDeleteEnquiry(enq.id)
                          }}
                          className="text-xs text-red-600 hover:text-red-800 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1"
                        >
                          <span>🗑</span> Delete
                        </button>
                      </div>
                    </div>

                    {/* Expanded Message */}
                    {expandedEnquiry === enq.id && (
                      <div className="px-6 pb-5">
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700 leading-relaxed">
                          <p className="text-xs font-bold text-[#1e3764] uppercase tracking-wider mb-2">
                            Message
                          </p>
                          <p className="whitespace-pre-wrap">{enq.message}</p>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-500">
                          <span className="bg-white border border-slate-200 px-3 py-1.5 rounded-lg">
                            📅 Received: {formatDateTime(enq.submittedAt)}
                          </span>
                          <a
                            href={`mailto:${enq.email}?subject=Re: ${encodeURIComponent(enq.subject)}`}
                            className="bg-[#1e3764] text-white px-3 py-1.5 rounded-lg font-semibold hover:bg-[#0d2444] transition-colors flex items-center gap-1"
                          >
                            ✉️ Reply via Gmail
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── GALLERY TAB ────────────────────────────────────────────────────── */}
        {activeTab === "gallery" && (
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 border-b border-slate-200 gap-3"
              style={{ backgroundColor: "#f8fafc" }}
            >
              <div>
                <h2
                  className="font-bold text-base sm:text-lg text-[#1e3764]"
                  style={{ fontFamily: "Fraunces, Georgia, serif" }}
                >
                  Photo Gallery Management
                </h2>
                <p className="text-xs text-slate-500">
                  Manage event photos displayed in the public gallery.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchGallery}
                  className="text-xs px-3 py-2 border border-slate-300 rounded-xl hover:bg-slate-50 transition-colors font-medium text-slate-600"
                >
                  🔄 Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddGalleryForm(!showAddGalleryForm)}
                  className="text-xs px-4 py-2 text-white rounded-xl font-semibold transition-colors flex items-center gap-1.5 shadow-sm"
                  style={{ backgroundColor: "#e07b00" }}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.backgroundColor = "#c06800")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.backgroundColor = "#e07b00")
                  }
                >
                  {showAddGalleryForm ? "✕ Close Form" : "+ Add Event Photo"}
                </button>
              </div>
            </div>

            {/* Add Gallery Form */}
            {showAddGalleryForm && (
              <form
                onSubmit={handleAddGallery}
                className="p-6 bg-amber-50/50 border-b border-amber-200 space-y-4"
              >
                <h3 className="font-bold text-sm text-[#1e3764]">
                  Upload New Photo
                </h3>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Event Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={galleryForm.title}
                    onChange={(e) =>
                      setGalleryForm({ ...galleryForm, title: e.target.value })
                    }
                    placeholder="e.g. Annual Sports 2K26"
                    className="w-full border border-slate-300 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#e07b00] focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Description{" "}
                    <span className="text-slate-400 font-normal">
                      (optional)
                    </span>
                  </label>
                  <textarea
                    value={galleryForm.description}
                    onChange={(e) =>
                      setGalleryForm({
                        ...galleryForm,
                        description: e.target.value,
                      })
                    }
                    placeholder="Brief description of the event..."
                    rows={2}
                    className="w-full border border-slate-300 rounded-xl px-4 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#e07b00] focus:border-transparent resize-none"
                  />
                </div>
                {/* Image Upload */}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Upload Image <span className="text-red-500">*</span>{" "}
                    <span className="text-slate-400 font-normal">
                      (JPEG, PNG, WebP, max 5MB)
                    </span>
                  </label>
                  <div
                    className="border-2 border-dashed border-slate-300 rounded-xl p-4 bg-white hover:border-[#e07b00] transition-colors cursor-pointer"
                    onClick={() => galleryInputRef.current?.click()}
                  >
                    <input
                      ref={galleryInputRef}
                      type="file"
                      required
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleGalleryFileChange}
                      className="hidden"
                    />
                    {galleryImage ? (
                      <div className="flex items-center gap-3">
                        <span className="text-2xl">🖼️</span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-800 truncate">
                            {galleryImage.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {(galleryImage.size / 1024).toFixed(0)} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setGalleryImage(null)
                            if (galleryInputRef.current)
                              galleryInputRef.current.value = ""
                          }}
                          className="text-xs text-red-500 hover:text-red-700 font-semibold px-2 py-1 rounded-lg hover:bg-red-50"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="text-center">
                        <span className="text-3xl block mb-1">📸</span>
                        <p className="text-sm font-medium text-slate-600">
                          Click to select image file
                        </p>
                      </div>
                    )}
                  </div>
                  {galleryImageError && (
                    <p className="text-xs text-red-600 mt-1.5 font-medium">
                      {galleryImageError}
                    </p>
                  )}
                </div>
                <div className="flex gap-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setShowAddGalleryForm(false)}
                    className="text-xs px-4 py-2 border border-slate-300 rounded-xl hover:bg-white transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={gallerySubmitting || !galleryImage}
                    className="text-xs px-5 py-2 text-white font-semibold rounded-xl transition-colors shadow-sm disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2 justify-center"
                    style={{ backgroundColor: "#1e3764" }}
                  >
                    {gallerySubmitting ? "Uploading..." : "Save Photo"}
                  </button>
                </div>
              </form>
            )}

            {galleryError && (
              <div className="mx-6 my-4 bg-red-50 border border-red-200 rounded-xl p-3 text-red-700 text-xs font-medium">
                {galleryError}
              </div>
            )}

            {galleryLoading ? (
              <div className="p-12 text-center text-slate-400">
                <div className="animate-spin inline-block w-8 h-8 border-4 border-slate-200 border-t-[#1e3764] rounded-full mb-3" />
                <p className="text-sm font-medium">Loading gallery...</p>
              </div>
            ) : (
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 bg-slate-50">
                {gallery.length === 0 && (
                  <div className="col-span-full p-12 text-center text-slate-400">
                    <span className="text-4xl block mb-2">🖼️</span>
                    <p className="text-sm font-semibold text-slate-600">
                      No gallery photos yet.
                    </p>
                  </div>
                )}
                {gallery.map((g) => (
                  <div
                    key={g.id}
                    className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex flex-col group"
                  >
                    <div className="h-40 bg-slate-200 overflow-hidden relative">
                      <img
                        src={`/api/uploads/gallery/${g.filename}`}
                        alt={g.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="p-3 flex-1 flex flex-col">
                      <h4 className="font-bold text-sm text-slate-800 line-clamp-1">
                        {g.title}
                      </h4>
                      {g.description && (
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2 flex-1">
                          {g.description}
                        </p>
                      )}
                      <div className="mt-3 flex items-center justify-between">
                        <span className="text-[10px] text-slate-400">
                          {formatDateShort(g.uploadedAt)}
                        </span>
                        <button
                          onClick={() => handleDeleteGallery(g.id)}
                          className="text-[10px] text-red-600 hover:text-red-800 font-bold px-2 py-1 bg-red-50 hover:bg-red-100 rounded-md transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
