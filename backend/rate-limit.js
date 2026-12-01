const { isIP } = require("node:net")
const { URL } = require("node:url")

function normalizeIp(value) {
  if (typeof value !== "string" || value.includes("%")) return null
  const version = isIP(value)
  if (version === 4) return value
  if (version !== 6) return null

  const ipv6 = new URL(`http://[${value}]/`).hostname.slice(1, -1)
  if (!ipv6.startsWith("::ffff:")) return ipv6
  const [high, low] = ipv6.slice(7).split(":").map((part) => parseInt(part, 16))
  return [high >> 8, high & 255, low >> 8, low & 255].join(".")
}

function clientIp(req, trustCloudflare = false) {
  // Enable only when every ingress path overwrites the header at a trusted edge.
  const forwardedIp = trustCloudflare === true
    ? normalizeIp(req.headers?.["cf-connecting-ip"])
    : null
  if (forwardedIp) return forwardedIp

  return normalizeIp(req.socket.remoteAddress) || "unknown"
}

function createRateLimiter({ windowMs, maxAttempts, message, trustCloudflare }) {
  // Counters live in this process and are independent across service instances.
  const attempts = new Map()
  const maxClients = 10_000

  // Entries are ordered by their most recent admitted request.
  function removeExpired(now) {
    const cutoff = now - windowMs
    for (const [key, timestamps] of attempts) {
      if (timestamps[timestamps.length - 1] > cutoff) break
      attempts.delete(key)
    }
  }

  setInterval(() => removeExpired(Date.now()), 5 * 60 * 1000).unref()

  return {
    count(req, res, next) {
      const key = clientIp(req, trustCloudflare)
      const now = Date.now()
      const recent = (attempts.get(key) || []).filter((time) => now - time < windowMs)
      if (recent.length >= maxAttempts) {
        res.setHeader("Retry-After", Math.ceil((recent[0] + windowMs - now) / 1000))
        return res.status(429).json({ error: message })
      }

      if (!attempts.delete(key) && attempts.size >= maxClients) {
        removeExpired(now)
        if (attempts.size >= maxClients) attempts.delete(attempts.keys().next().value)
      }

      recent.push(now)
      attempts.set(key, recent)
      next()
    },
    reset(req) {
      const key = clientIp(req, trustCloudflare)
      if (key !== "unknown") attempts.delete(key)
    },
  }
}

module.exports = { clientIp, createRateLimiter }
