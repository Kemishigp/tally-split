import { test } from "node:test";
import assert from "node:assert/strict";
import { computeSettlementTransactions } from "../src/domain/settlement.js";
import { Balance } from "../src/domain/types.js";

function applyTransactions(balances: Balance[], transactions: ReturnType<typeof computeSettlementTransactions>): Map<string, number> {
  const result = new Map(balances.map((b) => [b.userId, b.netCents]));
  for (const t of transactions) {
    result.set(t.fromUser, (result.get(t.fromUser) ?? 0) + t.amountCents);
    result.set(t.toUser, (result.get(t.toUser) ?? 0) - t.amountCents);
  }
  return result;
}

test("simple two-person settlement: one transaction", () => {
  const balances: Balance[] = [
    { userId: "A", netCents: 1000 },
    { userId: "B", netCents: -1000 },
  ];
  const txns = computeSettlementTransactions(balances);
  assert.equal(txns.length, 1);
  assert.deepEqual(txns[0], { fromUser: "B", toUser: "A", amountCents: 1000 });
});

test("balances already at zero produce no transactions", () => {
  const balances: Balance[] = [
    { userId: "A", netCents: 0 },
    { userId: "B", netCents: 0 },
  ];
  assert.deepEqual(computeSettlementTransactions(balances), []);
});

test("every transaction amount is a positive integer", () => {
  const balances: Balance[] = [
    { userId: "A", netCents: 733 },
    { userId: "B", netCents: 211 },
    { userId: "C", netCents: -944 },
  ];
  const txns = computeSettlementTransactions(balances);
  for (const t of txns) {
    assert.ok(Number.isInteger(t.amountCents));
    assert.ok(t.amountCents > 0);
  }
});

test("settling every suggested transaction brings every balance to exactly zero", () => {
  const scenarios: Balance[][] = [
    [
      { userId: "A", netCents: 2500 },
      { userId: "B", netCents: -1000 },
      { userId: "C", netCents: -1500 },
    ],
    [
      { userId: "A", netCents: 5000 },
      { userId: "B", netCents: 3000 },
      { userId: "C", netCents: -4000 },
      { userId: "D", netCents: -4000 },
    ],
    [
      { userId: "A", netCents: 100 },
      { userId: "B", netCents: -50 },
      { userId: "C", netCents: -30 },
      { userId: "D", netCents: -20 },
    ],
  ];

  for (const balances of scenarios) {
    const txns = computeSettlementTransactions(balances);
    const after = applyTransactions(balances, txns);
    for (const [, netCents] of after) {
      assert.equal(netCents, 0);
    }
  }
});

test("never produces more than (participants with nonzero balance - 1) transactions", () => {
  // A range of randomized zero-sum scenarios -- the proof that this
  // greedy algorithm can't do worse than N-1 transactions relies on
  // every step fully zeroing out at least one participant, so it's
  // worth checking across more than just hand-picked cases.
  let seed = 42;
  function rand() {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  }

  for (let trial = 0; trial < 200; trial++) {
    const n = 2 + Math.floor(rand() * 8); // 2..9 participants
    const raw = Array.from({ length: n }, () => Math.floor(rand() * 2000) - 1000);
    // Force the scenario to be zero-sum by adjusting the last entry.
    raw[n - 1] -= raw.reduce((s, v) => s + v, 0);

    const balances: Balance[] = raw.map((netCents, i) => ({ userId: `U${i}`, netCents }));
    const nonZero = balances.filter((b) => b.netCents !== 0).length;
    const txns = computeSettlementTransactions(balances);

    assert.ok(
      txns.length <= Math.max(0, nonZero - 1),
      `trial ${trial}: ${txns.length} transactions for ${nonZero} nonzero participants (balances: ${JSON.stringify(balances)})`
    );

    const after = applyTransactions(balances, txns);
    for (const [, netCents] of after) {
      assert.equal(netCents, 0);
    }
  }
});
