/**
 * A live end-to-end test: a real HTTP server, a real listening
 * WebSocketServer, and a real `ws` client connecting over an actual
 * socket -- not a simulated event emitter standing in for one. This is
 * the rigor check for the real-time feature the same way
 * repository.test.ts is the rigor check for the SQL: prove the actual
 * wire protocol works, not just that the code compiles.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, Server } from "node:http";
import WebSocket from "ws";
import { connectMemory } from "../src/db/connection.js";
import { PostgresRepository } from "../src/db/postgresRepository.js";
import { GroupService } from "../src/service/groupService.js";
import { createApp } from "../src/api/app.js";
import { createHub } from "../src/ws/hub.js";

const SECRET = "test-secret";

async function startServer(): Promise<{ server: Server; port: number; close: () => Promise<void> }> {
  const pool = await connectMemory();
  const repo = new PostgresRepository(pool);
  const server = createServer();
  const hub = createHub(server, SECRET);
  const service = new GroupService(repo, SECRET, (groupId) => hub.notifyGroupChanged(groupId));
  const app = createApp(service, SECRET);
  server.on("request", app);

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    server,
    port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        hub.close();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function waitForMessage(ws: WebSocket, timeoutMs = 3000): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for a WebSocket message")), timeoutMs);
    ws.once("message", (raw) => {
      clearTimeout(timer);
      resolve(JSON.parse(raw.toString()));
    });
  });
}

function waitForOpen(ws: WebSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
  });
}

test("a group member gets a live WebSocket notification when another member adds an expense", async () => {
  const { port, close } = await startServer();
  const base = `http://localhost:${port}`;

  try {
    const aliceReg = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice", email: "alice@example.com", password: "password123" }),
    }).then((r) => r.json());
    const bobReg = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Bob", email: "bob@example.com", password: "password123" }),
    }).then((r) => r.json());

    const group = await fetch(`${base}/api/groups`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aliceReg.token}` },
      body: JSON.stringify({ name: "Trip" }),
    }).then((r) => r.json());

    await fetch(`${base}/api/groups/${group.id}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aliceReg.token}` },
      body: JSON.stringify({ email: "bob@example.com" }),
    });

    const ws = new WebSocket(`ws://localhost:${port}/ws?token=${bobReg.token}`);
    await waitForOpen(ws);
    ws.send(JSON.stringify({ type: "subscribe", groupId: group.id }));
    // Give the server a moment to process the subscribe message before
    // triggering the mutation, so there's no race between "subscribed"
    // and "expense created".
    await new Promise((r) => setTimeout(r, 50));

    const nextMessage = waitForMessage(ws);

    await fetch(`${base}/api/groups/${group.id}/expenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aliceReg.token}` },
      body: JSON.stringify({
        paidBy: aliceReg.user.id,
        amountCents: 2000,
        description: "Dinner",
        expenseDate: "2026-01-10",
        splitType: "equal",
        participants: [{ userId: aliceReg.user.id }, { userId: bobReg.user.id }],
      }),
    });

    const message = await nextMessage;
    assert.equal(message.type, "group_updated");
    assert.equal(message.groupId, group.id);

    ws.close();
  } finally {
    await close();
  }
});

test("connecting without a valid token is rejected", async () => {
  const { port, close } = await startServer();
  try {
    const ws = new WebSocket(`ws://localhost:${port}/ws?token=not-a-real-token`);
    const closeEvent = await new Promise<{ code: number }>((resolve) => {
      ws.once("close", (code) => resolve({ code }));
    });
    assert.equal(closeEvent.code, 4001);
  } finally {
    await close();
  }
});

test("a member not subscribed to a group receives no notification for it", async () => {
  const { port, close } = await startServer();
  const base = `http://localhost:${port}`;
  try {
    const aliceReg = await fetch(`${base}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Alice", email: "alice@example.com", password: "password123" }),
    }).then((r) => r.json());

    const group = await fetch(`${base}/api/groups`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aliceReg.token}` },
      body: JSON.stringify({ name: "Trip" }),
    }).then((r) => r.json());

    const ws = new WebSocket(`ws://localhost:${port}/ws?token=${aliceReg.token}`);
    await waitForOpen(ws);
    // Deliberately not subscribing to the group.

    let received = false;
    ws.on("message", () => {
      received = true;
    });

    await fetch(`${base}/api/groups/${group.id}/expenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${aliceReg.token}` },
      body: JSON.stringify({
        paidBy: aliceReg.user.id,
        amountCents: 1000,
        description: "Coffee",
        expenseDate: "2026-01-10",
        splitType: "equal",
        participants: [{ userId: aliceReg.user.id }],
      }),
    });

    await new Promise((r) => setTimeout(r, 200));
    assert.equal(received, false);
    ws.close();
  } finally {
    await close();
  }
});
