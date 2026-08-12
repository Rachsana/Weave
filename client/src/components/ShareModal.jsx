import { useEffect, useState } from "react";
import api from "../api";

// Wires up to POST /api/docs/:id/invite, GET /api/docs/:id/collaborators, and
// DELETE /api/docs/:id/collaborators/:userId. The remove button only appears
// for the owner — the server enforces this too (403 for anyone else), this is
// just UI-level tidiness so non-owners aren't shown a control that'll fail.
export default function ShareModal({ docId, isOwner, onClose }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [status, setStatus] = useState(null);
  const [collaborators, setCollaborators] = useState([]);
  const [loading, setLoading] = useState(false);

  const shareLink = `${window.location.origin}/doc/${docId}`;

  useEffect(() => {
    api
      .get(`/docs/${docId}/collaborators`)
      .then(({ data }) => setCollaborators(data.collaborators))
      .catch(() => {});
  }, [docId]);

  async function onInvite(e) {
    e.preventDefault();
    setLoading(true);
    setStatus(null);
    try {
      const { data } = await api.post(`/docs/${docId}/invite`, { email, role });
      setCollaborators(data.collaborators);
      setStatus({ type: "success", message: `Invited ${email} as ${role}.` });
      setEmail("");
    } catch (err) {
      setStatus({ type: "error", message: err.response?.data?.error || "Could not send invite." });
    } finally {
      setLoading(false);
    }
  }

  async function removeCollaborator(userId, name) {
    const confirmed = window.confirm(`Remove ${name} from this document?`);
    if (!confirmed) return;
    try {
      const { data } = await api.delete(`/docs/${docId}/collaborators/${userId}`);
      setCollaborators(data.collaborators);
    } catch (err) {
      setStatus({ type: "error", message: err.response?.data?.error || "Could not remove collaborator." });
    }
  }

  function copyLink() {
    navigator.clipboard.writeText(shareLink);
    setStatus({ type: "success", message: "Link copied." });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Share this document</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="modal-section">
          <label className="modal-label">Anyone with the link and an account</label>
          <div className="share-link-row">
            <input readOnly value={shareLink} onFocus={(e) => e.target.select()} />
            <button type="button" onClick={copyLink}>Copy</button>
          </div>
        </div>

        {isOwner && (
          <form onSubmit={onInvite} className="modal-section">
            <label className="modal-label">Invite by email</label>
            <div className="invite-row">
              <input
                type="email"
                placeholder="teammate@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
              <button type="submit" disabled={loading}>{loading ? "Inviting…" : "Invite"}</button>
            </div>
          </form>
        )}

        {status && <div className={`modal-status modal-status-${status.type}`}>{status.message}</div>}

        <div className="modal-section">
          <label className="modal-label">People with access</label>
          {collaborators.length === 0 && <p className="modal-empty">Only you have access right now.</p>}
          <ul className="collaborator-list">
            {collaborators.map((c) => (
              <li key={c.userId}>
                <span className="thread-dot" />
                <span className="collaborator-name">{c.name} ({c.user})</span>
                <span className="collaborator-role">{c.role}</span>
                {isOwner && (
                  <button className="collaborator-remove" onClick={() => removeCollaborator(c.userId, c.name)}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
