import { strict as assert } from "node:assert"
import { test } from "node:test"
import { isValidExportTimestamp } from "./enquiryTimestamp.ts"

test("accepts UTC and numeric offsets through ±14:00", () => {
  for (const offset of [
    "Z", "+00:00", "-00:00", "+05:30", "+0530", "-05:30", "-0530",
    "+13:59", "-13:59", "+14:00", "-14:00", "+1400", "-1400",
  ]) {
    assert.ok(isValidExportTimestamp(`2026-12-03T10:30:00.123${offset}`), offset)
  }
})

test("rejects offsets outside the policy and malformed offsets", () => {
  for (const offset of [
    "+14:01", "-14:01", "+1401", "-1401", "+15:00", "-15:00",
    "+23:59", "-23:59", "+24:00", "-24:00", "+05:60", "-05:60",
  ]) {
    assert.equal(isValidExportTimestamp(`2026-12-03T10:30:00${offset}`), false, offset)
  }
})

test("keeps strict calendar validation and equivalent instants", () => {
  assert.ok(isValidExportTimestamp("2024-02-29T10:30:00Z"))
  for (const timestamp of [
    "2025-02-29T10:30:00Z", "2026-02-30T10:30:00Z", "2026-13-03T10:30:00Z",
    "2026-12-03T24:00:00Z", "2026-12-03T10:60:00Z", "2026-12-03T10:30:00",
  ]) {
    assert.equal(isValidExportTimestamp(timestamp), false, timestamp)
  }

  const instants = [
    "2026-12-03T10:30:00.123Z", "2026-12-03T16:00:00.123+05:30",
    "2026-12-03T05:00:00.123-05:30",
  ]
  assert.ok(instants.every(isValidExportTimestamp))
  assert.equal(new Set(instants.map(timestamp => Date.parse(timestamp))).size, 1)
})
