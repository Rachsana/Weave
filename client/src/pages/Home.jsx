import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";
import ShareModal from "../components/ShareModal";

export default function Home() {
  const [docs, setDocs] = useState(null); // null = loading
  const [shareDocId, setShareDocId] = useState(null);
  const navigate = useNavigate();
  const currentUser = JSON.parse(localStorage.getItem("user") || "{}");

  useEffect(() => {
    api.get("/docs").then(({ data }) => setDocs(data)).catch(() => setDocs([]));
  }, []);

  async function createDoc() {
    const title = window.prompt("Name your document", "Untitled Document");
    if (title === null) return; // user cancelled
    const { data } = await api.post("/docs", { title: title.trim() || "Untitled Document" });
    navigate(`/doc/${data.id}`);
  }

  async function deleteDoc(e, doc) {
    e.preventDefault();
    e.stopPropagation();
    const confirmed = window.confirm(`Delete "${doc.title}"? This cannot be undone.`);
    if (!confirmed) return;

    try {
      await api.delete(`/docs/${doc._id}`);
      setDocs((prev) => prev.filter((d) => d._id !== doc._id));
    } catch (err) {
      alert(err.response?.data?.error || "Could not delete document.");
    }
  }

  function logout() {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/login");
  }

  function timeAgo(dateStr) {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  return (
    <div className="home-page">
      <header className="home-topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">〰️</span>
          <span className="brand-name">Weave</span>
        </div>
        <div className="home-topbar-right">
          <span className="hello-text">Hi, {currentUser.name || "there"}</span>
          <button className="btn btn-ghost" onClick={logout}>Log out</button>
        </div>
      </header>

      <div className="home-hero">
        <div>
          <h1>Your documents</h1>
          <p className="home-subtitle">Write together, in real time.</p>
        </div>
        <button className="btn btn-primary btn-lg" onClick={createDoc}>+ New document</button>
      </div>

      {docs === null && <div className="doc-grid-loading">Loading…</div>}

      {docs && docs.length === 0 && (
        <div className="empty-state">
          <p>You don't have any documents yet.</p>
          <button className="btn btn-primary" onClick={createDoc}>Create your first document</button>
        </div>
      )}

      {docs && docs.length > 0 && (
        <div className="doc-grid">
          {docs.map((d) => {
            const isOwner = d.owner === currentUser.id;
            return (
              <div key={d._id} className="doc-card">
                <Link to={`/doc/${d._id}`} className="doc-card-main">
                  <span className="doc-card-icon">📄</span>
                  <span className="doc-card-title">{d.title}</span>
                  <span className="doc-card-meta">Updated {timeAgo(d.updatedAt)}</span>
                </Link>
                <div className="doc-card-actions">
                  <button className="doc-card-share" onClick={() => setShareDocId(d._id)}>Share</button>
                  {isOwner && (
                    <button className="doc-card-delete" onClick={(e) => deleteDoc(e, d)} title="Delete document">
                      Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {shareDocId && (
        <ShareModal
          docId={shareDocId}
          isOwner={docs?.find((d) => d._id === shareDocId)?.owner === currentUser.id}
          onClose={() => setShareDocId(null)}
        />
      )}
    </div>
  );
}
