const { Readable } = require("node:stream")
const { pipeline } = require("node:stream/promises")

function sanitizePdfFilename(filename) {
  const leaf = filename.split(/[\\/]/).pop()
  const clean = leaf.replace(/[<>:"|?*\p{Cc}\p{Cs}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "_")
    .replace(/[. ]+$/g, "")
  const extension = clean.match(/\.pdf$/i)?.[0] ?? ".pdf"
  let stem = clean.replace(/(?:\.pdf)+$/i, "").replace(/^[. ]+|[. ]+$/g, "")
  if (/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(stem)) {
    stem = `_${stem}`
  }

  let safeStem = ""
  let bytes = Buffer.byteLength(extension)
  for (const character of stem) {
    bytes += Buffer.byteLength(character)
    if (bytes > 255) break
    safeStem += character
  }
  return (safeStem.replace(/[. ]+$/g, "") || "notice") + extension
}

function pdfAttachment(filename) {
  const name = sanitizePdfFilename(filename)
  const ascii = name.replace(/[^\x20-\x7e]|%/g, "_")
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

function hasPdfHeader(buffer) {
  return /^%PDF-[12]\.[0-9][\r\n]/.test(buffer.toString("latin1", 0, 9))
}

async function sendNoticePdf(req, res, load, { timeoutMs, maxBytes }) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  res.once("close", abort)
  const timer = setTimeout(() => {
    if (res.destroyed || res.writableFinished) return
    if (res.headersSent) res.destroy()
    else res.status(504).json({ error: "Notice PDF download timed out." })
    abort()
  }, timeoutMs)
  let source

  try {
    const notice = await load()
    if (controller.signal.aborted) return
    if (!notice) return res.status(404).json({ error: "Notice PDF not found." })

    const upstream = await fetch(notice.url, {
      signal: controller.signal, redirect: "error", headers: { "Accept-Encoding": "identity" },
    })
    if (upstream.status !== 200 || !upstream.body) {
      await upstream.body?.cancel()
      if (upstream.status === 404 || upstream.status === 410) {
        return res.status(404).json({ error: "Notice PDF not found." })
      }
      return res.status(502).json({ error: "Notice PDF is unavailable." })
    }

    const encoding = upstream.headers.get("content-encoding")
    const length = upstream.headers.get("content-length")
    const expected = length === null ? null : Number(length)
    source = Readable.fromWeb(upstream.body, { signal: controller.signal })
    if ((encoding && encoding !== "identity") || (length !== null &&
        (!/^\d+$/.test(length) || !Number.isSafeInteger(expected) || expected > maxBytes))) {
      return res.status(502).json({ error: "Notice PDF exceeds delivery limits or has invalid headers." })
    }

    const chunks = []
    let size = 0
    for await (const chunk of source) {
      size += chunk.length
      if (size > maxBytes || (expected !== null && size > expected)) {
        return res.status(502).json({ error: "Notice PDF exceeds delivery limits or has an invalid length." })
      }
      chunks.push(chunk)
    }
    if (controller.signal.aborted) return
    const pdf = Buffer.concat(chunks, size)
    if ((expected !== null && size !== expected) || !hasPdfFraming(pdf)) {
      return res.status(502).json({ error: "Notice file is not a complete PDF." })
    }

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": pdfAttachment(notice.filename),
      "Content-Length": String(size),
    })
    if (req.method === "HEAD") return res.end()

    await pipeline(Readable.from([pdf]), res, { signal: controller.signal })
  } catch {
    if (res.destroyed || controller.signal.aborted) return
    if (res.headersSent) return res.destroy()
    res.status(502).json({ error: "Notice PDF is unavailable." })
  } finally {
    clearTimeout(timer)
    source?.destroy()
    res.off("close", abort)
  }
}

function hasPdfFraming(pdf) {
  if (!Buffer.isBuffer(pdf) || !hasPdfHeader(pdf)) return false

  let end = pdf.length
  while (end && [0, 9, 10, 12, 13, 32].includes(pdf[end - 1])) end--
  return pdf.toString("latin1", Math.max(0, end - 5), end) === "%%EOF"
}

module.exports = { sanitizePdfFilename, hasPdfHeader, hasPdfFraming, sendNoticePdf }
