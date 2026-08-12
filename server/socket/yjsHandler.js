import * as Y from "yjs";
import Document from "../models/Document.js";

// In-memory map of docId -> Y.Doc, holding the MERGED state for this server instance.
// Why this is needed even with multiple instances behind Redis:
// Socket.IO's Redis adapter relays room broadcasts socket-to-socket across nodes,
// but it does NOT give the receiving node's *application code* a callback — so a
// node that never had a directly-connected client for a given update would never
// see it, and its local merged Y.Doc would drift from reality.
//
// Fix: every raw Yjs update is ALSO published on a plain Redis pub/sub channel
// (separate from the Socket.IO adapter's own channels). Every instance subscribes
// and applies every update to its local merged doc. Because Yjs updates are
// commutative and idempotent, applying them in any order — or twice — is safe,
// so every instance converges to the same final state without needing a
// distributed lock or a single "source of truth" node.
const docs = new Map(); // docId -> Y.Doc
const saveTimers = new Map(); // docId -> interval handle
const activeRooms = new Map(); // docId -> count of connected sockets (this instance)

const SAVE_INTERVAL_MS = 2000; // matches original app's auto-save cadence
const SNAPSHOT_INTERVAL_MS = 5 * 60 * 1000; // periodic version snapshot every 5 min
const MAX_VERSIONS = 50;

export function createYjsManager(redisPub, redisSub) {
  redisSub.subscribe("yjs-updates", (message, channel) => {
    // message format: "<docId>|<base64 update>"
    const sep = message.indexOf("|");
    const docId = message.slice(0, sep);
    const update = Buffer.from(message.slice(sep + 1), "base64");
    const yDoc = docs.get(docId);
    if (yDoc) Y.applyUpdate(yDoc, update, "redis"); // origin tag prevents re-publishing our own relayed update
  });

  async function getOrLoadDoc(docId) {
    if (docs.has(docId)) return docs.get(docId);

    const yDoc = new Y.Doc();
    const record = await Document.findById(docId).select("yState");
    if (record?.yState) {
      Y.applyUpdate(yDoc, new Uint8Array(record.yState));
    }
    docs.set(docId, yDoc);
    return yDoc;
  }

  function applyLocalUpdate(docId, update, yDoc) {
    Y.applyUpdate(yDoc, update, "local");
    // Publish so every OTHER instance's merged doc also applies this update.
    // .publish() returns a promise. If the connection drops mid-command (routine
    // with cloud Redis on a free tier), that promise rejects — and an unawaited
    // rejected promise crashes the whole Node process by default. Catch it here
    // so a transient network blip just drops one update instead of the server.
    redisPub
      .publish("yjs-updates", `${docId}|${Buffer.from(update).toString("base64")}`)
      .catch((err) => console.error("[yjs] publish failed (will retry on next edit):", err.message));
  }

  async function persist(docId) {
    const yDoc = docs.get(docId);
    if (!yDoc) return;
    const yState = Buffer.from(Y.encodeStateAsUpdate(yDoc));
    await Document.findByIdAndUpdate(docId, { yState });
  }

  async function snapshotVersion(docId, userId, label = "auto") {
    const yDoc = docs.get(docId);
    if (!yDoc) return;
    const yState = Buffer.from(Y.encodeStateAsUpdate(yDoc));
    const doc = await Document.findById(docId).select("versions");
    if (!doc) return;

    doc.versions.push({ yState, createdBy: userId, label });
    if (doc.versions.length > MAX_VERSIONS) {
      doc.versions = doc.versions.slice(doc.versions.length - MAX_VERSIONS);
    }
    await doc.save();
  }

  function registerRoomEntry(docId, userId) {
    activeRooms.set(docId, (activeRooms.get(docId) || 0) + 1);

    if (!saveTimers.has(docId)) {
      const saveHandle = setInterval(() => persist(docId).catch(console.error), SAVE_INTERVAL_MS);
      const snapshotHandle = setInterval(
        () => snapshotVersion(docId, userId, "auto").catch(console.error),
        SNAPSHOT_INTERVAL_MS
      );
      saveTimers.set(docId, [saveHandle, snapshotHandle]);
    }
  }

  function registerRoomExit(docId) {
    const count = (activeRooms.get(docId) || 1) - 1;
    activeRooms.set(docId, Math.max(count, 0));

    if (count <= 0) {
      // No one connected to this doc on THIS instance — stop timers and free memory.
      // Final persist on the way out so nothing is lost.
      persist(docId).catch(console.error);
      const handles = saveTimers.get(docId);
      if (handles) handles.forEach(clearInterval);
      saveTimers.delete(docId);
      docs.delete(docId);
      activeRooms.delete(docId);
    }
  }

  return {
    getOrLoadDoc,
    applyLocalUpdate,
    persist,
    snapshotVersion,
    registerRoomEntry,
    registerRoomExit,
  };
}
