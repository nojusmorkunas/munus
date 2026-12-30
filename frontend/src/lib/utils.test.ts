import assert from "node:assert/strict"
import test from "node:test"
import { CURRENCIES, formatPrice } from "./utils.ts"

test("CURRENCIES includes PHP", () => {
  assert.ok(CURRENCIES.includes("PHP"))
})

test("formatPrice formats PHP with the peso symbol", () => {
  assert.equal(formatPrice("1234.50", "en-PH", "PHP"), "₱1,234.50")
  assert.equal(formatPrice("1234,50", "en-US", "PHP"), "₱1,234.50")
})
