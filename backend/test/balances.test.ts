import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBalances } from "../src/domain/balances.js";
import { Expense, Settlement } from "../src/domain/types.js";

function expense(paidBy: string, amountCents: number, splits: { userId: string; shareCents: number }[]): Expense {
  return {
    id: `exp-${Math.random()}`,
    groupId: "g1",
    paidBy,
    amountCents,
    description: "test",
    expenseDate: "2026-01-01",
    splitType: "equal",
    splits,
    createdAt: "2026-01-01",
  };
}

test("one expense paid by A, split evenly between A and B: B owes A half", () => {
  const balances = computeBalances(
    ["A", "B"],
    [
      expense("A", 1000, [
        { userId: "A", shareCents: 500 },
        { userId: "B", shareCents: 500 },
      ]),
    ],
    []
  );
  const byUser = Object.fromEntries(balances.map((b) => [b.userId, b.netCents]));
  assert.equal(byUser["A"], 500);
  assert.equal(byUser["B"], -500);
});

test("balances always sum to exactly zero across any number of expenses", () => {
  const balances = computeBalances(
    ["A", "B", "C"],
    [
      expense("A", 900, [
        { userId: "A", shareCents: 300 },
        { userId: "B", shareCents: 300 },
        { userId: "C", shareCents: 300 },
      ]),
      expense("B", 600, [
        { userId: "A", shareCents: 200 },
        { userId: "B", shareCents: 200 },
        { userId: "C", shareCents: 200 },
      ]),
      expense("C", 100, [
        { userId: "A", shareCents: 50 },
        { userId: "C", shareCents: 50 },
      ]),
    ],
    []
  );
  const total = balances.reduce((s, b) => s + b.netCents, 0);
  assert.equal(total, 0);
});

test("a settlement payment reduces the payer's debt and the recipient's credit", () => {
  const exp = expense("A", 1000, [
    { userId: "A", shareCents: 500 },
    { userId: "B", shareCents: 500 },
  ]);
  const settlement: Settlement = {
    id: "s1",
    groupId: "g1",
    fromUser: "B",
    toUser: "A",
    amountCents: 500,
    settledAt: "2026-01-02",
  };
  const balances = computeBalances(["A", "B"], [exp], [settlement]);
  const byUser = Object.fromEntries(balances.map((b) => [b.userId, b.netCents]));
  assert.equal(byUser["A"], 0);
  assert.equal(byUser["B"], 0);
});

test("a member with no expenses and no settlements has a zero balance", () => {
  const balances = computeBalances(["A", "B", "C"], [], []);
  assert.deepEqual(
    balances.map((b) => b.netCents),
    [0, 0, 0]
  );
});
