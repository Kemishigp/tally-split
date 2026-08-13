import { useEffect, useRef } from "react";
import { API_BASE } from "../api/client";

/**
 * Subscribes to live updates for one group and calls `onUpdate` whenever
 * the server signals that group changed (another member added an
 * expense, recorded a settlement, etc). The socket carries only a
 * signal -- the caller is expected to refetch, which keeps this hook
 * from needing to know the shape of a group's data at all.
 */
export function useGroupSocket(token: string | null, groupId: string | null, onUpdate: () => void) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (!token || !groupId) return;

    const wsUrl = API_BASE.replace(/^http/, "ws") + `/ws?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "subscribe", groupId }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "group_updated" && msg.groupId === groupId) {
          onUpdateRef.current();
        }
      } catch {
        // ignore malformed messages
      }
    };

    return () => {
      ws.close();
    };
  }, [token, groupId]);
}
