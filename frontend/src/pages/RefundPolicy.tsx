import { Link } from "react-router-dom";

export default function RefundPolicy() {
  return (
    <main className="card stack" style={{ maxWidth: 760, margin: "32px auto", padding: "clamp(18px, 5vw, 32px)" }}>
      <div className="kicker">No paid services</div>
      <h1 style={{ margin: 0 }}>Payments</h1>
      <p className="muted" style={{ margin: 0 }}>
        This project does not offer paid plans, subscriptions, or in-app purchases. It does not collect payment details.
      </p>
      <Link to="/app">Return to CanineSense</Link>
    </main>
  );
}
