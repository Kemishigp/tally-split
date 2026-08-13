import { test } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { Express } from "express";
import { connectMemory } from "../src/db/connection.js";
import { PostgresRepository } from "../src/db/postgresRepository.js";
import { GroupService } from "../src/service/groupService.js";
import { createApp } from "../src/api/app.js";

const SECRET = "test-secret";

async function buildTestApp(): Promise<Express> {
  const pool = await connectMemory();
  const repo = new PostgresRepository(pool);
  const service = new GroupService(repo, SECRET);
  return createApp(service, SECRET);
}

async function registerAndLogin(app: Express, name: string, email: string) {
  const res = await request(app).post("/api/auth/register").send({ name, email, password: "password123" });
  return { token: res.body.token as string, user: res.body.user as { id: string; name: string; email: string } };
}

test("GET /api/health", async () => {
  const app = await buildTestApp();
  const res = await request(app).get("/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.body.status, "ok");
});

test("register then login", async () => {
  const app = await buildTestApp();
  const reg = await request(app).post("/api/auth/register").send({ name: "Alice", email: "alice@example.com", password: "password123" });
  assert.equal(reg.status, 201);
  assert.ok(reg.body.token);

  const login = await request(app).post("/api/auth/login").send({ email: "alice@example.com", password: "password123" });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);

  const wrongPassword = await request(app).post("/api/auth/login").send({ email: "alice@example.com", password: "nope12345" });
  assert.equal(wrongPassword.status, 401);
});

test("protected routes 401 without a token", async () => {
  const app = await buildTestApp();
  const res = await request(app).get("/api/groups");
  assert.equal(res.status, 401);
});

test("full HTTP flow: register two users, create a group, add an expense, settle up", async () => {
  const app = await buildTestApp();
  const alice = await registerAndLogin(app, "Alice", "alice@example.com");
  const bob = await registerAndLogin(app, "Bob", "bob@example.com");

  const groupRes = await request(app)
    .post("/api/groups")
    .set("Authorization", `Bearer ${alice.token}`)
    .send({ name: "Cabin trip" });
  assert.equal(groupRes.status, 201);
  const groupId = groupRes.body.id;

  const addMemberRes = await request(app)
    .post(`/api/groups/${groupId}/members`)
    .set("Authorization", `Bearer ${alice.token}`)
    .send({ email: "bob@example.com" });
  assert.equal(addMemberRes.status, 201);

  const expenseRes = await request(app)
    .post(`/api/groups/${groupId}/expenses`)
    .set("Authorization", `Bearer ${alice.token}`)
    .send({
      paidBy: alice.user.id,
      amountCents: 4000,
      description: "Groceries",
      expenseDate: "2026-01-10",
      splitType: "equal",
      participants: [{ userId: alice.user.id }, { userId: bob.user.id }],
    });
  assert.equal(expenseRes.status, 201);

  const detailRes = await request(app)
    .get(`/api/groups/${groupId}`)
    .set("Authorization", `Bearer ${bob.token}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.body.expenses.length, 1);
  assert.equal(detailRes.body.suggestedTransactions.length, 1);
  assert.equal(detailRes.body.suggestedTransactions[0].amountCents, 2000);

  const settleRes = await request(app)
    .post(`/api/groups/${groupId}/settlements`)
    .set("Authorization", `Bearer ${bob.token}`)
    .send({ fromUser: bob.user.id, toUser: alice.user.id, amountCents: 2000 });
  assert.equal(settleRes.status, 201);

  const finalRes = await request(app)
    .get(`/api/groups/${groupId}`)
    .set("Authorization", `Bearer ${alice.token}`);
  assert.deepEqual(
    finalRes.body.balances.map((b: { netCents: number }) => b.netCents),
    [0, 0]
  );
});

test("an outsider cannot see group details (403)", async () => {
  const app = await buildTestApp();
  const alice = await registerAndLogin(app, "Alice", "alice@example.com");
  const eve = await registerAndLogin(app, "Eve", "eve@example.com");

  const groupRes = await request(app)
    .post("/api/groups")
    .set("Authorization", `Bearer ${alice.token}`)
    .send({ name: "Private trip" });

  const res = await request(app)
    .get(`/api/groups/${groupRes.body.id}`)
    .set("Authorization", `Bearer ${eve.token}`);
  assert.equal(res.status, 403);
});

test("adding an expense with a bad split is rejected with 400", async () => {
  const app = await buildTestApp();
  const alice = await registerAndLogin(app, "Alice", "alice@example.com");
  const groupRes = await request(app)
    .post("/api/groups")
    .set("Authorization", `Bearer ${alice.token}`)
    .send({ name: "Trip" });

  const res = await request(app)
    .post(`/api/groups/${groupRes.body.id}/expenses`)
    .set("Authorization", `Bearer ${alice.token}`)
    .send({
      paidBy: alice.user.id,
      amountCents: 1000,
      description: "Dinner",
      expenseDate: "2026-01-05",
      splitType: "exact",
      participants: [{ userId: alice.user.id, value: 300 }],
    });
  assert.equal(res.status, 400);
});
