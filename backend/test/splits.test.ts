import { test } from "node:test";
import assert from "node:assert/strict";
import { computeSplits } from "../src/domain/splits.js";

test("equal split of an amount divisible by participant count", () => {
  const result = computeSplits(9000, "equal", [{ userId: "A" }, { userId: "B" }, { userId: "C" }]);
  assert.equal(result.valid, true);
  assert.deepEqual(
    result.splits.map((s) => s.shareCents),
    [3000, 3000, 3000]
  );
});

test("equal split with a remainder distributes extra cents one at a time, sum matches exactly", () => {
  // 100 cents / 3 people = 33.33... -- someone has to get the extra cent.
  const result = computeSplits(100, "equal", [{ userId: "A" }, { userId: "B" }, { userId: "C" }]);
  assert.equal(result.valid, true);
  const total = result.splits.reduce((s, x) => s + x.shareCents, 0);
  assert.equal(total, 100);
  // Every share is 33 or 34, never anything else.
  assert.ok(result.splits.every((s) => s.shareCents === 33 || s.shareCents === 34));
});

test("exact split must sum to the expense total", () => {
  const ok = computeSplits(1000, "exact", [
    { userId: "A", value: 600 },
    { userId: "B", value: 400 },
  ]);
  assert.equal(ok.valid, true);
  assert.deepEqual(
    ok.splits.map((s) => s.shareCents),
    [600, 400]
  );

  const bad = computeSplits(1000, "exact", [
    { userId: "A", value: 600 },
    { userId: "B", value: 300 },
  ]);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors[0].includes("900"));
});

test("percentage split must sum to exactly 100%", () => {
  const ok = computeSplits(10000, "percentage", [
    { userId: "A", value: 50 },
    { userId: "B", value: 50 },
  ]);
  assert.equal(ok.valid, true);
  assert.deepEqual(
    ok.splits.map((s) => s.shareCents),
    [5000, 5000]
  );

  const bad = computeSplits(10000, "percentage", [
    { userId: "A", value: 60 },
    { userId: "B", value: 30 },
  ]);
  assert.equal(bad.valid, false);
});

test("percentage split with an uneven ratio still sums exactly to the total (largest-remainder rounding)", () => {
  // 33.33% / 33.33% / 33.34% of $10.00 -- naive rounding could easily
  // land one cent short or over.
  const result = computeSplits(1000, "percentage", [
    { userId: "A", value: 33.33 },
    { userId: "B", value: 33.33 },
    { userId: "C", value: 33.34 },
  ]);
  assert.equal(result.valid, true);
  const total = result.splits.reduce((s, x) => s + x.shareCents, 0);
  assert.equal(total, 1000);
});

test("rejects a duplicate participant", () => {
  const result = computeSplits(1000, "equal", [{ userId: "A" }, { userId: "A" }]);
  assert.equal(result.valid, false);
});

test("rejects zero or negative amounts", () => {
  const result = computeSplits(0, "equal", [{ userId: "A" }]);
  assert.equal(result.valid, false);
});

test("rejects an empty participant list", () => {
  const result = computeSplits(1000, "equal", []);
  assert.equal(result.valid, false);
});
