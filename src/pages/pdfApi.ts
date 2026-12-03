export function pdfApiUrl(path: string, value = import.meta.env?.VITE_PDF_API_ORIGIN): string {
  if (!value?.trim()) return path

  const origin = new URL(value.trim())
  const isLocalHttp = origin.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
  if ((origin.protocol !== "https:" && !isLocalHttp) || origin.username ||
      origin.password || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("VITE_PDF_API_ORIGIN must be an HTTPS origin.")
  }
  return origin.origin + path
}

export function noticePdfUrl(filename: string): string {
  return pdfApiUrl(`/api/uploads/${encodeURIComponent(filename)}`)
}
