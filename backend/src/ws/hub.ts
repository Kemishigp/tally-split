/**
 * Real-time layer: clients connect once, subscribe to whichever groups
 * they have open, and get a lightweight "this group changed" ping
 * whenever another member adds an expense, records a settlement, etc.
 * The client reacts by refetching that group's REST endpoint -- the
 * socket carries a signal, not the data itself, which keeps this hub
 * from having to duplicate the API's serialization logic.
 */
import type { Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { verifyToken } from "../auth/jwt.js";

interface ClientMessage {
  type: "subscribe" | "unsubscribe";
  groupId: string;
}

export interface Hub {
  notifyGroupChanged: (groupId: string) => void;
  close: () => void;
}

export function createHub(httpServer: HttpServer, jwtSecret: string, path = "/ws"): Hub {
  const wss = new WebSocketServer({ server: httpServer, path });
  const subscribers = new Map<string, Set<WebSocket>>();

  function subscribe(groupId: string, ws: WebSocket) {
    if (!subscribers.has(groupId)) subscribers.set(groupId, new Set());
    subscribers.get(groupId)!.add(ws);
  }

  function unsubscribeAll(ws: WebSocket) {
    for (const set of subscribers.values()) {
      set.delete(ws);
    }
  }

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url ?? "", "http://localhost");
    const token = url.searchParams.get("token") ?? "";
    const payload = verifyToken(token, jwtSecret);
    if (!payload) {
      ws.close(4001, "Unauthorized");
      return;
    }

    ws.on("message", (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === "subscribe" && typeof msg.groupId === "string") {
        subscribe(msg.groupId, ws);
      } else if (msg.type === "unsubscribe" && typeof msg.groupId === "string") {
        subscribers.get(msg.groupId)?.delete(ws);
      }
    });

    ws.on("close", () => unsubscribeAll(ws));
  });

  return {
    notifyGroupChanged(groupId: string) {
      const set = subscribers.get(groupId);
      if (!set) return;
      const message = JSON.stringify({ type: "group_updated", groupId });
      for (const ws of set) {
        if (ws.readyState === WebSocket.OPEN) ws.send(message);
      }
    },
    close() {
      wss.close();
    },
  };
}
