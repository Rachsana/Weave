import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import * as Y from "yjs";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";

// Wires a Y.Doc + Awareness instance to the server over Socket.IO.
// Returns { yDoc, awareness, socket, role, connected } for the editor to consume.
//
// This replaces the old plain-textarea 'send-changes' / 'receive-changes' model:
// instead of broadcasting raw text and overwriting on last-write-wins, every
// change is expressed as a Yjs update (a CRDT operation), which merges
// deterministically no matter what order updates from different clients arrive in.
export function useYjsDocument(docId) {
  const [connected, setConnected] = useState(false);
  const [role, setRole] = useState(null);
  const yDocRef = useRef(null);
  const awarenessRef = useRef(null);
  const socketRef = useRef(null);

  if (!yDocRef.current) yDocRef.current = new Y.Doc();
  if (!awarenessRef.current) awarenessRef.current = new Awareness(yDocRef.current);

  useEffect(() => {
    const yDoc = yDocRef.current;
    const awareness = awarenessRef.current;

    const socket = io(import.meta.env.VITE_SERVER_URL, {
      auth: { token: localStorage.getItem("token") },
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("join-document", { docId });
    });

    socket.on("sync-init", ({ update, role: r }) => {
      Y.applyUpdate(yDoc, Uint8Array.from(update), "server");
      setRole(r);
      setConnected(true);
    });

    socket.on("yjs-update", ({ update }) => {
      Y.applyUpdate(yDoc, Uint8Array.from(update), "server");
    });

    socket.on("awareness-update", ({ update }) => {
      applyAwarenessUpdate(awareness, Uint8Array.from(update), "server");
    });

    socket.on("error", (err) => {
      console.error("[socket] error:", err.error);
    });

    // Local edits -> emit as a Yjs update (skip updates that originated from the server itself)
    const onDocUpdate = (update, origin) => {
      if (origin === "server" || origin === "redis") return;
      socket.emit("yjs-update", { docId, update: Array.from(update) });
    };
    yDoc.on("update", onDocUpdate);

    // Local cursor/selection -> emit as an awareness update
    const onAwarenessUpdate = ({ added, updated, removed }, origin) => {
      if (origin === "server") return;
      const changed = added.concat(updated).concat(removed);
      const update = encodeAwarenessUpdate(awareness, changed);
      socket.emit("awareness-update", { docId, update: Array.from(update) });
    };
    awareness.on("update", onAwarenessUpdate);

    return () => {
      yDoc.off("update", onDocUpdate);
      awareness.off("update", onAwarenessUpdate);
      socket.disconnect();
    };
  }, [docId]);

  return { yDoc: yDocRef.current, awareness: awarenessRef.current, socket: socketRef.current, role, connected };
}
