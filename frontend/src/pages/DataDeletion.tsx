import { Link } from "react-router-dom";

export default function DataDeletion() {
  return (
    <main className="card stack" style={{ maxWidth: 760, margin: "32px auto", padding: "clamp(18px, 5vw, 32px)" }}>
      <div className="kicker">Dog-only data controls</div>
      <h1 style={{ margin: 0 }}>Manage dog profiles and recordings</h1>
      <p className="muted" style={{ margin: 0 }}>
        CanineSense has no owner account or contact profile. You can remove an individual dog profile or recording
        from the corresponding workspace page.
      </p>
      <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
        <Link to="/app/dogs" className="btn accent">Manage dog profiles</Link>
        <Link to="/app/history" className="btn ghost">Manage recordings</Link>
      </div>
      <p className="tiny" style={{ margin: 0 }}>
        Deleting a dog profile may not automatically remove recordings previously linked to it. Review and remove
        those recordings separately in History.
      </p>
    </main>
  );
}
