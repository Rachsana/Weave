import { useEffect, useState } from "react";

// Reads the LIVE list of connected collaborators straight from Yjs Awareness —
// the same data source that powers the colored cursors in the editor — so this
// is never out of sync with who's actually present. Updates in real time as
// people join, leave, or set their cursor info.
export default function Presence({ awareness }) {
  const [peers, setPeers] = useState([]);

  useEffect(() => {
    if (!awareness) return;

    function sync() {
      const states = Array.from(awareness.getStates().entries()).map(([clientId, state]) => ({
        clientId,
        name: state.user?.name || "Anonymous",
        color: state.user?.color || "#888",
      }));
      setPeers(states);
    }

    sync();
    awareness.on("change", sync);
    return () => awareness.off("change", sync);
  }, [awareness]);

  if (peers.length === 0) {
    return <div className="presence-stack presence-empty">Connecting…</div>;
  }

  return (
    <div className="presence-stack" title={peers.map((p) => p.name).join(", ")}>
      {peers.slice(0, 5).map((p) => (
        <div key={p.clientId} className="presence-avatar" style={{ background: p.color }} title={p.name}>
          {p.name.charAt(0).toUpperCase()}
        </div>
      ))}
      {peers.length > 5 && <div className="presence-avatar presence-more">+{peers.length - 5}</div>}
      <span className="presence-label">{peers.length} online</span>
    </div>
  );
}
