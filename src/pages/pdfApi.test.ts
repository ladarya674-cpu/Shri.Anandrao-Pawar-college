import { strict as assert } from "node:assert"
import { test } from "node:test"
import { noticePdfUrl, pdfApiUrl } from "./pdfApi.ts"

test("PDF requests use the relative API by default and encode download keys", () => {
  assert.equal(pdfApiUrl("/api/notices", ""), "/api/notices")
  assert.equal(noticePdfUrl("a name.pdf"), "/api/uploads/a%20name.pdf")
})

test("PDF requests can target a configured HTTPS origin or a local HTTP fixture", () => {
  assert.equal(pdfApiUrl("/api/notices", "https://pdf.example/"), "https://pdf.example/api/notices")
  assert.equal(pdfApiUrl("/api/uploads/legacy", "http://127.0.0.1:3001"), "http://127.0.0.1:3001/api/uploads/legacy")
})

test("PDF origin rejects insecure remote origins, credentials, paths and URL parameters", () => {
  for (const origin of [
    "http://pdf.example", "https://fixture:fixture@pdf.example", "//pdf.example",
    "https://pdf.example/api", "https://pdf.example/?key=test", "https://pdf.example/#fragment",
  ]) {
    assert.throws(() => pdfApiUrl("/api/notices", origin))
  }
})
