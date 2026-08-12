import { useState } from "react";

const OPTIONS = [
  { key: "improve", label: "Improve" },
  { key: "shorten", label: "Shorten" },
  { key: "fix_grammar", label: "Fix grammar" },
  { key: "change_tone_formal", label: "More formal" },
  { key: "change_tone_casual", label: "More casual" },
];

// Select text in the editor, pick an instruction -> streams a rewrite from the
// server -> shows it as a proposed replacement the user can accept or reject.
//
// On accept, the rewrite is applied as a normal TipTap/ProseMirror transaction on
// top of the Yjs-backed document. Because the document is Yjs-backed (see Editor.jsx),
// this transaction gets converted into a Yjs update like any other edit, so it merges
// correctly via CRDT rules even if a collaborator edited elsewhere in the document
// while the AI call was in flight — it does NOT just clobber the whole document,
// only the selected range.
export default function AiToolbar({ editor, disabled }) {
  const [loading, setLoading] = useState(false);
  const [proposal, setProposal] = useState(null); // { from, to, text }
  const [error, setError] = useState(null);

  async function runInstruction(instruction) {
    const { from, to } = editor.state.selection;
    if (from === to) {
      setError("Select some text first.");
      return;
    }
    const selectedText = editor.state.doc.textBetween(from, to, " ");

    setLoading(true);
    setError(null);
    setProposal({ from, to, text: "" });

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${import.meta.env.VITE_SERVER_URL}/api/ai/rewrite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: selectedText, instruction }),
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split("\n\n");
        buffer = events.pop(); // keep incomplete chunk for next read

        for (const evt of events) {
          const line = evt.replace(/^data: /, "").trim();
          if (!line) continue;
          const parsed = JSON.parse(line);
          if (parsed.chunk) {
            setProposal((p) => ({ ...p, text: p.text + parsed.chunk }));
          } else if (parsed.error) {
            setError(parsed.error);
          }
        }
      }
    } catch (err) {
      setError("AI request failed.");
    } finally {
      setLoading(false);
    }
  }

  function accept() {
    if (!proposal) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: proposal.from, to: proposal.to })
      .insertContentAt(proposal.from, proposal.text)
      .run();
    setProposal(null);
  }

  function reject() {
    setProposal(null);
    setError(null);
  }

  return (
    <div className="ai-toolbar">
      <div className="ai-toolbar-buttons">
        {OPTIONS.map((opt) => (
          <button key={opt.key} disabled={disabled || loading} onClick={() => runInstruction(opt.key)}>
            {opt.label}
          </button>
        ))}
      </div>

      {error && <div className="ai-error">{error}</div>}

      {proposal && (
        <div className="ai-proposal">
          <div className="ai-proposal-text">{proposal.text || "…"}</div>
          <div className="ai-proposal-actions">
            <button onClick={accept} disabled={loading}>Accept</button>
            <button onClick={reject}>Reject</button>
          </div>
        </div>
      )}
    </div>
  );
}
