import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import { useYjsDocument } from "../hooks/useYjsDocument";
import AiToolbar from "../components/AiToolbar";
import Presence from "../components/Presence";
import ShareModal from "../components/ShareModal";
import api from "../api";

const CURSOR_COLORS = ["#C9622B", "#2F6F62", "#3E5C9A", "#B5457A", "#7A5CC9", "#C9962B"];

function colorFor(userId) {
  const idx = Math.abs([...userId].reduce((a, c) => a + c.charCodeAt(0), 0)) % CURSOR_COLORS.length;
  return CURSOR_COLORS[idx];
}

export default function Editor() {
  const { docId } = useParams();
  const navigate = useNavigate();
  const { yDoc, awareness, role, connected, socket } = useYjsDocument(docId);
  const [meta, setMeta] = useState(null); // { title, role }
  const [shareOpen, setShareOpen] = useState(false);
  const [savedLabel, setSavedLabel] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const currentUser = JSON.parse(localStorage.getItem("user") || "{}");

  useEffect(() => {
    api.get(`/docs/${docId}`).then(({ data }) => setMeta(data)).catch(() => {});
  }, [docId]);

  useEffect(() => {
    if (!socket) return;
    const onVersionSaved = () => {
      setSavedLabel("Saved just now");
      const t = setTimeout(() => setSavedLabel(""), 2500);
      return () => clearTimeout(t);
    };
    // Keeps the title in sync live if a collaborator renames it while you're
    // viewing the same document — no refresh needed.
    const onTitleUpdated = ({ title }) => {
      setMeta((m) => (m ? { ...m, title } : m));
    };
    socket.on("version-saved", onVersionSaved);
    socket.on("title-updated", onTitleUpdated);
    return () => {
      socket.off("version-saved", onVersionSaved);
      socket.off("title-updated", onTitleUpdated);
    };
  }, [socket]);

  function startEditingTitle() {
    if (role === "viewer") return;
    setTitleDraft(meta?.title || "");
    setEditingTitle(true);
  }

  function submitTitle() {
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!trimmed || trimmed === meta?.title) return;
    setMeta((m) => (m ? { ...m, title: trimmed } : m)); // optimistic
    socket?.emit("rename-document", { title: trimmed });
  }

  async function deleteDocument() {
    const confirmed = window.confirm(`Delete "${meta?.title || "this document"}"? This cannot be undone.`);
    if (!confirmed) return;
    try {
      await api.delete(`/docs/${docId}`);
      navigate("/");
    } catch (err) {
      alert(err.response?.data?.error || "Could not delete document.");
    }
  }

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ history: false }), // history is handled by Yjs, not TipTap's local undo stack
        Collaboration.configure({ document: yDoc }),
        CollaborationCursor.configure({
          provider: { awareness },
          user: {
            name: currentUser.name || "Anonymous",
            color: colorFor(currentUser.id || "anon"),
          },
        }),
      ],
      editable: role !== "viewer",
    },
    [yDoc, awareness, role]
  );

  if (!connected) {
    return (
      <div className="editor-loading">
        <div className="spinner" />
        <span>Connecting…</span>
      </div>
    );
  }

  return (
    <div className="editor-page">
      <header className="editor-topbar">
        <div className="editor-topbar-left">
          <Link to="/" className="back-link">← Weave</Link>
          <div className="doc-title-block">
            {editingTitle ? (
              <input
                autoFocus
                className="doc-title-input"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={submitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setEditingTitle(false);
                }}
                maxLength={200}
              />
            ) : (
              <span className="doc-title-display">
                <h1>{meta?.title || "Untitled Document"}</h1>
                {role !== "viewer" && (
                  <button className="title-edit-btn" onClick={startEditingTitle} title="Rename document" aria-label="Rename document">
                    ✏️
                  </button>
                )}
              </span>
            )}
            {role && <span className={`role-pill role-${role}`}>{role}</span>}
          </div>
        </div>

        <div className="editor-topbar-right">
          {savedLabel && <span className="saved-indicator">{savedLabel}</span>}
          <Presence awareness={awareness} />
          <button className="btn btn-primary" onClick={() => setShareOpen(true)}>Share</button>
          {role === "owner" && (
            <button className="btn btn-danger" onClick={deleteDocument} title="Delete document">
              Delete
            </button>
          )}
        </div>
      </header>

      {editor && <AiToolbar editor={editor} disabled={role === "viewer"} />}

      <div className="editor-surface">
        <EditorContent editor={editor} className="editor-content" />
      </div>

      {shareOpen && <ShareModal docId={docId} isOwner={role === "owner"} onClose={() => setShareOpen(false)} />}
    </div>
  );
}
