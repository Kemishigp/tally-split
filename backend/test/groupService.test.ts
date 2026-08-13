import { test } from "node:test";
import assert from "node:assert/strict";
import { connectMemory } from "../src/db/connection.js";
import { PostgresRepository } from "../src/db/postgresRepository.js";
import { GroupService } from "../src/service/groupService.js";

async function makeService() {
  const pool = await connectMemory();
  const repo = new PostgresRepository(pool);
  const changed: string[] = [];
  const service = new GroupService(repo, "test-secret", (groupId) => changed.push(groupId));
  return { service, changed };
}

async function registerUser(service: GroupService, name: string, email: string) {
  const result = await service.register(name, email, "password123");
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("unreachable");
  return result.value;
}

test("register rejects a short password", async () => {
  const { service } = await makeService();
  const result = await service.register("Alice", "alice@example.com", "short");
  assert.equal(result.ok, false);
});

test("register rejects a duplicate email", async () => {
  const { service } = await makeService();
  await registerUser(service, "Alice", "alice@example.com");
  const result = await service.register("Alice Two", "alice@example.com", "password123");
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 409);
});

test("login succeeds with correct credentials and fails with wrong password, without leaking which part was wrong", async () => {
  const { service } = await makeService();
  await service.register("Alice", "alice@example.com", "password123");

  const good = await service.login("alice@example.com", "password123");
  assert.equal(good.ok, true);

  const badPassword = await service.login("alice@example.com", "wrongpassword");
  assert.equal(badPassword.ok, false);

  const badEmail = await service.login("nobody@example.com", "password123");
  assert.equal(badEmail.ok, false);
  if (!badPassword.ok && !badEmail.ok) {
    assert.deepEqual(badPassword.errors, badEmail.errors);
  }
});

test("only a group member can view group detail", async () => {
  const { service } = await makeService();
  const alice = await registerUser(service, "Alice", "alice@example.com");
  const bob = await registerUser(service, "Bob", "bob@example.com");

  const groupResult = await service.createGroup("Trip", alice.user.id);
  assert.equal(groupResult.ok, true);
  if (!groupResult.ok) throw new Error("unreachable");

  const asOwner = await service.getGroupDetail(groupResult.value.id, alice.user.id);
  assert.equal(asOwner.ok, true);

  const asOutsider = await service.getGroupDetail(groupResult.value.id, bob.user.id);
  assert.equal(asOutsider.ok, false);
  if (!asOutsider.ok) assert.equal(asOutsider.status, 403);
});

test("addExpense validates splits through the domain layer and rejects a bad exact split", async () => {
  const { service } = await makeService();
  const alice = await registerUser(service, "Alice", "alice@example.com");
  const bob = await registerUser(service, "Bob", "bob@example.com");
  const group = await service.createGroup("Trip", alice.user.id);
  if (!group.ok) throw new Error("unreachable");
  await service.addMemberByEmail(group.value.id, alice.user.id, "bob@example.com");

  const bad = await service.addExpense(group.value.id, alice.user.id, {
    groupId: group.value.id,
    paidBy: alice.user.id,
    amountCents: 1000,
    description: "Dinner",
    expenseDate: "2026-01-05",
    splitType: "exact",
    participants: [
      { userId: alice.user.id, value: 400 },
      { userId: bob.user.id, value: 400 },
    ],
  });
  assert.equal(bad.ok, false);

  const good = await service.addExpense(group.value.id, alice.user.id, {
    groupId: group.value.id,
    paidBy: alice.user.id,
    amountCents: 1000,
    description: "Dinner",
    expenseDate: "2026-01-05",
    splitType: "exact",
    participants: [
      { userId: alice.user.id, value: 600 },
      { userId: bob.user.id, value: 400 },
    ],
  });
  assert.equal(good.ok, true);
});

test("addExpense rejects a payer or participant who isn't in the group", async () => {
  const { service } = await makeService();
  const alice = await registerUser(service, "Alice", "alice@example.com");
  const outsider = await registerUser(service, "Eve", "eve@example.com");
  const group = await service.createGroup("Trip", alice.user.id);
  if (!group.ok) throw new Error("unreachable");

  const result = await service.addExpense(group.value.id, alice.user.id, {
    groupId: group.value.id,
    paidBy: alice.user.id,
    amountCents: 1000,
    description: "Dinner",
    expenseDate: "2026-01-05",
    splitType: "equal",
    participants: [{ userId: alice.user.id }, { userId: outsider.user.id }],
  });
  assert.equal(result.ok, false);
});

test("a full flow: two expenses then settling up brings balances to zero, and triggers the change callback", async () => {
  const { service, changed } = await makeService();
  const alice = await registerUser(service, "Alice", "alice@example.com");
  const bob = await registerUser(service, "Bob", "bob@example.com");
  const group = await service.createGroup("Trip", alice.user.id);
  if (!group.ok) throw new Error("unreachable");
  await service.addMemberByEmail(group.value.id, alice.user.id, "bob@example.com");

  await service.addExpense(group.value.id, alice.user.id, {
    groupId: group.value.id,
    paidBy: alice.user.id,
    amountCents: 2000,
    description: "Hotel",
    expenseDate: "2026-01-01",
    splitType: "equal",
    participants: [{ userId: alice.user.id }, { userId: bob.user.id }],
  });

  const detail = await service.getGroupDetail(group.value.id, alice.user.id);
  assert.equal(detail.ok, true);
  if (!detail.ok) throw new Error("unreachable");
  assert.equal(detail.value.suggestedTransactions.length, 1);
  const txn = detail.value.suggestedTransactions[0];
  assert.equal(txn.fromUser, bob.user.id);
  assert.equal(txn.toUser, alice.user.id);
  assert.equal(txn.amountCents, 1000);

  const settle = await service.recordSettlement(group.value.id, bob.user.id, bob.user.id, alice.user.id, 1000);
  assert.equal(settle.ok, true);

  const after = await service.getGroupDetail(group.value.id, alice.user.id);
  assert.equal(after.ok, true);
  if (!after.ok) throw new Error("unreachable");
  assert.deepEqual(
    after.value.balances.map((b) => b.netCents),
    [0, 0]
  );
  assert.deepEqual(after.value.suggestedTransactions, []);

  // Group-changed notifications fired for: create group's addMember,
  // addExpense, and recordSettlement.
  assert.ok(changed.length >= 2);
  assert.ok(changed.every((g) => g === group.value.id));
});

test("recordSettlement rejects a settlement the requester isn't a party to", async () => {
  const { service } = await makeService();
  const alice = await registerUser(service, "Alice", "alice@example.com");
  const bob = await registerUser(service, "Bob", "bob@example.com");
  const carol = await registerUser(service, "Carol", "carol@example.com");
  const group = await service.createGroup("Trip", alice.user.id);
  if (!group.ok) throw new Error("unreachable");
  await service.addMemberByEmail(group.value.id, alice.user.id, "bob@example.com");
  await service.addMemberByEmail(group.value.id, alice.user.id, "carol@example.com");

  const result = await service.recordSettlement(group.value.id, alice.user.id, bob.user.id, carol.user.id, 500);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 403);
});
