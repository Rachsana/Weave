# 🧵 Weave — Real-Time Collaborative Editor with AI-Assisted Writing

A full-stack real-time document collaboration app — React, Node.js, Socket.IO, Yjs (CRDT), MongoDB, and Redis — with an inline AI rewrite assistant powered by the Google Gemini API (free tier).

**[Live Demo](#)** · **[Repository](https://github.com/Rachsana/Myrealtimeeditor)**

> Replace the Live Demo link above once deployed.

## 🔥 Features

- **Real-time collaborative editing** via Yjs (CRDT) — concurrent edits merge deterministically, no overwrites
- **Live cursor & selection tracking** — see collaborators' cursors, names, and colors as they type
- **Version history** — automatic snapshots + manual "save version," with restore
- **Inline AI rewrite** — select text, choose Improve / Shorten / Fix grammar / Change tone, and accept or reject a streamed AI suggestion
- **JWT authentication**, with the same access check enforced on both REST routes and the Socket.IO room join
- **Document permissions** — owner / editor / viewer roles per document
- **Horizontally scalable** — Socket.IO Redis adapter lets multiple server instances share rooms and broadcasts
- **Dockerized** — one command spins up MongoDB, Redis, and two server instances behind the same Redis adapter

## 🛠 Tech Stack

| Layer          | Tech                                                       |
| -------------- | ----------------------------------------------------------- |
| Frontend       | React (Vite), TipTap (rich text), Yjs, Socket.IO client      |
| Backend        | Node.js, Express, Socket.IO, Yjs                             |
| Real-time sync | Yjs CRDT + Socket.IO Redis adapter                            |
| Database       | MongoDB + Mongoose                                            |
| Cache/Pub-Sub  | Redis (Socket.IO adapter + cross-instance Yjs propagation)    |
| Auth           | JWT + bcryptjs                                                |
| Validation     | Zod (REST bodies **and** socket payloads)                     |
| AI             | Google Gemini API (`@google/generative-ai`, free tier), streamed via SSE          |
| Infra          | Docker + docker-compose, deployed on AWS                       |

## 📸 Screenshots

| Login | Register |
|---|---|
| ![Login](./screenshots/login.png) | ![Register](./screenshots/register.png) |


| Home | Editor with live cursors |
|---|---|
| ![Home](./screenshots/home.png) | ![Editor](./screenshots/editor.png) |

| AI rewrite toolbar | Share Tool |
|---|---|
| ![AI Toolbar](./screenshots/ai.png) | ![Share](./screenshots/share.png) |

## 🏗 Architecture

```
Browser (React + TipTap + Yjs)
        │
        │  WebSocket (JWT-authenticated handshake)
        ▼
   Socket.IO  ──────────────►  Redis (adapter: cross-instance room broadcast)
        │                            │
        ▼                            ▼
     Express  ◄──────────────  Redis (pub/sub: cross-instance Yjs update propagation)
        │
        ▼
    MongoDB (Yjs binary state + version snapshots + users/docs)

   Express also exposes POST /api/ai/rewrite → Google Gemini API (streamed via SSE, free tier)
```

### How real-time sync works

1. Client opens a document → REST `GET /api/docs/:id` checks the user is the owner or a collaborator, returns the latest Yjs state.
2. Client opens a Socket.IO connection (JWT verified at handshake) and emits `join-document`.
3. **The server re-checks document access at this point too** — not just on the REST route — before allowing the socket to join the room. This closes the gap where a client could otherwise join any document's room directly over the socket, bypassing the REST check entirely.
4. As the user types, TipTap's ProseMirror changes are converted to a Yjs update and emitted as `yjs-update`.
5. The server applies the update to an in-memory merged `Y.Doc` for that document, publishes it on a Redis pub/sub channel (so every other server instance's merged doc stays in sync), and relays it to every other client in the room via `socket.to(room).emit()` — which the Socket.IO Redis adapter fans out across instances.
6. Every 2 seconds, the merged state is persisted to MongoDB. Every 5 minutes (or on manual trigger), a full snapshot is pushed into the document's `versions` array for history/restore.
7. Cursor position and selection are shared via the Yjs Awareness protocol, relayed the same way as document updates but never persisted (purely ephemeral).

### Why a separate Redis pub/sub channel for Yjs updates, in addition to the Socket.IO adapter?

The Socket.IO Redis adapter relays room broadcasts **socket-to-socket** across instances — it does not give a receiving instance's application code a callback. So a server with no directly-connected client for a given document would never see that document's edits, and its own in-memory merged `Y.Doc` (used for persistence) would silently drift out of date. Publishing updates on a plain Redis channel that every instance subscribes to fixes this — and because Yjs updates are commutative and idempotent, every instance converges to the same final state regardless of order.

### Why AI rewrites are safe during concurrent editing

The AI feature never edits the document directly — the server only returns rewritten text. The client applies an accepted rewrite as a normal ProseMirror transaction on the selected range, which TipTap's Yjs binding converts into a standard Yjs update. It merges through the exact same CRDT rules as a human typing, so an AI rewrite landing while a collaborator is editing elsewhere in the document doesn't clobber their work — only the selected range is touched.

## 📁 Project Structure

```
weave/
├── docker-compose.yml
├── screenshots/
├── server/
│   ├── index.js               # Express + Socket.IO entry point
│   ├── config/db.js
│   ├── models/                # User.js, Document.js (Yjs state + versions + collaborators)
│   ├── middleware/             # auth.js (JWT), rateLimiter.js
│   ├── schemas/validation.js   # Zod schemas — REST bodies AND socket payloads
│   ├── routes/                 # auth.js, docs.js, ai.js
│   ├── socket/                 # index.js (Redis adapter, room auth, event handlers)
│   │                           # yjsHandler.js (merged Y.Doc + persistence + snapshots)
│   ├── utils/gemini.js         # streamed Google Gemini API wrapper (free tier)
│   └── Dockerfile
└── client/
    └── src/
        ├── pages/               # Login, Register, Home, Editor
        ├── components/          # AiToolbar.jsx, Presence.jsx
        ├── hooks/useYjsDocument.js   # Y.Doc + Awareness + Socket.IO wiring
        └── App.jsx
```

## 🚀 Setup

### Option A — Docker (recommended; also demonstrates the Redis adapter working across instances)

```bash
cp .env.example .env
# fill in JWT_SECRET and GEMINI_API_KEY in .env
docker compose up --build
```

This starts MongoDB, Redis, **two** server instances (ports 5000 and 5001, both using the same Redis adapter), and the client on port 4173. Open two browser tabs pointed at different server instances to see edits sync across processes, not just within one.

### Option B — Manual local dev

**MongoDB & Redis** — run locally or via Docker (`docker run -p 27017:27017 mongo:7`, `docker run -p 6379:6379 redis:7-alpine`).

**Server:**
```bash
cd server
npm install
cp .env.example .env
# fill in MONGO_URI, JWT_SECRET, REDIS_URL, GEMINI_API_KEY
npm run dev
```

**Client:**
```bash
cd client
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173

## 🌐 Deployment

- **Backend** → AWS EC2 (or ECS/Fargate for multi-instance) with Docker + docker-compose; ensure the security group allows WebSocket traffic and, if using a load balancer, that it supports WebSocket upgrade / sticky sessions.
- **Frontend** → Vercel/Netlify or S3 + CloudFront.
- **MongoDB** → MongoDB Atlas.
- **Redis** → Amazon ElastiCache, Upstash, or Redis Cloud.
- Set `VITE_SERVER_URL` (client) and `CLIENT_ORIGIN` (server, for CORS) to your deployed URLs.

## 🔒 Security notes

- Document access is checked **twice** for every session: once on the REST fetch, once again on the Socket.IO room join — the second check exists specifically because a socket connection can otherwise be used to bypass REST-layer authorization.
- Auth routes and the AI route are both rate-limited (`express-rate-limit`) — auth against brute-force, AI against cost abuse.
- All request bodies **and** socket payloads are validated with Zod before touching the database.
- The Gemini API key lives only on the server; the client never sees it.

## 💡 Known limitations / next steps

- Awareness (cursor) state is ephemeral and per-connection; a client reconnecting mid-session briefly loses others' cursor positions until the next awareness broadcast.
- Version restore currently replaces the live document wholesale rather than offering a diff/merge view.
- No offline support yet — Yjs supports this via `y-indexeddb`, which would be the natural next addition.
- No automated tests yet — Jest/Supertest for REST routes and a Socket.IO integration test are the next priority.

## 📄 License

MIT
