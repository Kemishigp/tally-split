/**
 * Runs the real PostgresRepository -- the same class production code
 * uses -- against pg-mem, a real (if partial) SQL engine, not a
 * hand-rolled JS mock of the repository's own interface. This proves
 * the actual parameterized SQL (joins, RETURNING, ON CONFLICT DO
 * NOTHING, foreign keys) is correct.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connectMemory } from "../src/db/connection.js";
import { PostgresRepository } from "../src/db/postgresRepository.js";

async function makeRepo() {
  const pool = await connectMemory();
  return new PostgresRepository(pool);
}

test("createUser + getUserByEmail round-trip, including the password hash", async () => {
  const repo = await makeRepo();
  const user = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "hashed-pw");
  const found = await repo.getUserByEmail("alice@example.com");
  assert.equal(found?.id, user.id);
  assert.equal(found?.passwordHash, "hashed-pw");
});

test("getUserByEmail returns null for an unknown email", async () => {
  const repo = await makeRepo();
  const found = await repo.getUserByEmail("nobody@example.com");
  assert.equal(found, null);
});

test("createGroup + addGroupMember + getGroupMembers", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const bob = await repo.createUser(randomUUID(), "Bob", "bob@example.com", "x");

  const group = await repo.createGroup(randomUUID(), "Cabin trip", alice.id);
  await repo.addGroupMember(group.id, alice.id);
  await repo.addGroupMember(group.id, bob.id);

  const members = await repo.getGroupMembers(group.id);
  assert.deepEqual(
    members.map((m) => m.name).sort(),
    ["Alice", "Bob"]
  );
});

test("addGroupMember is idempotent (ON CONFLICT DO NOTHING)", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const group = await repo.createGroup(randomUUID(), "Trip", alice.id);
  await repo.addGroupMember(group.id, alice.id);
  await repo.addGroupMember(group.id, alice.id); // should not throw or duplicate
  const members = await repo.getGroupMembers(group.id);
  assert.equal(members.length, 1);
});

test("isGroupMember reflects membership accurately", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const bob = await repo.createUser(randomUUID(), "Bob", "bob@example.com", "x");
  const group = await repo.createGroup(randomUUID(), "Trip", alice.id);
  await repo.addGroupMember(group.id, alice.id);

  assert.equal(await repo.isGroupMember(group.id, alice.id), true);
  assert.equal(await repo.isGroupMember(group.id, bob.id), false);
});

test("getGroupsForUser returns only groups the user belongs to", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const bob = await repo.createUser(randomUUID(), "Bob", "bob@example.com", "x");
  const groupA = await repo.createGroup(randomUUID(), "A", alice.id);
  const groupB = await repo.createGroup(randomUUID(), "B", bob.id);
  await repo.addGroupMember(groupA.id, alice.id);
  await repo.addGroupMember(groupB.id, bob.id);

  const aliceGroups = await repo.getGroupsForUser(alice.id);
  assert.deepEqual(
    aliceGroups.map((g) => g.name),
    ["A"]
  );
});

test("createExpense persists splits and getExpensesForGroup reads them back joined correctly", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const bob = await repo.createUser(randomUUID(), "Bob", "bob@example.com", "x");
  const group = await repo.createGroup(randomUUID(), "Trip", alice.id);
  await repo.addGroupMember(group.id, alice.id);
  await repo.addGroupMember(group.id, bob.id);

  await repo.createExpense({
    id: randomUUID(),
    groupId: group.id,
    paidBy: alice.id,
    amountCents: 1000,
    description: "Dinner",
    expenseDate: "2026-01-05",
    splitType: "equal",
    splits: [
      { userId: alice.id, shareCents: 500 },
      { userId: bob.id, shareCents: 500 },
    ],
  });

  const expenses = await repo.getExpensesForGroup(group.id);
  assert.equal(expenses.length, 1);
  assert.equal(expenses[0].description, "Dinner");
  assert.equal(expenses[0].splits.length, 2);
  const total = expenses[0].splits.reduce((s, sp) => s + sp.shareCents, 0);
  assert.equal(total, 1000);
});

test("deleteExpense removes the expense and its splits (cascade), returns false for an unknown id", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const group = await repo.createGroup(randomUUID(), "Trip", alice.id);
  await repo.addGroupMember(group.id, alice.id);

  const expense = await repo.createExpense({
    id: randomUUID(),
    groupId: group.id,
    paidBy: alice.id,
    amountCents: 500,
    description: "Coffee",
    expenseDate: "2026-01-05",
    splitType: "equal",
    splits: [{ userId: alice.id, shareCents: 500 }],
  });

  const deleted = await repo.deleteExpense(expense.id, group.id);
  assert.equal(deleted, true);

  const remaining = await repo.getExpensesForGroup(group.id);
  assert.equal(remaining.length, 0);

  const deletedAgain = await repo.deleteExpense(expense.id, group.id);
  assert.equal(deletedAgain, false);
});

test("createSettlement + getSettlementsForGroup", async () => {
  const repo = await makeRepo();
  const alice = await repo.createUser(randomUUID(), "Alice", "alice@example.com", "x");
  const bob = await repo.createUser(randomUUID(), "Bob", "bob@example.com", "x");
  const group = await repo.createGroup(randomUUID(), "Trip", alice.id);
  await repo.addGroupMember(group.id, alice.id);
  await repo.addGroupMember(group.id, bob.id);

  await repo.createSettlement({ id: randomUUID(), groupId: group.id, fromUser: bob.id, toUser: alice.id, amountCents: 500 });

  const settlements = await repo.getSettlementsForGroup(group.id);
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0].amountCents, 500);
  assert.equal(settlements[0].fromUser, bob.id);
});
