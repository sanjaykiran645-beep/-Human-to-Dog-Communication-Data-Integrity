import { Link } from "react-router-dom";
import Logo from "../Logo";

export default function TermsOfService() {
  return (
    <div className="land" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="land-nav" style={{ maxWidth: 960, margin: "0 auto", width: "100%" }}>
        <Link to="/app" className="brand" style={{ textDecoration: "none", color: "inherit" }}>
          <Logo />
          <div><div className="brand-name">CanineSense</div><div className="brand-sub">Terms</div></div>
        </Link>
        <Link to="/app" className="btn ghost">Dashboard</Link>
      </header>
      <main style={{ maxWidth: 840, margin: "40px auto 60px", padding: "0 24px", width: "100%", flex: 1 }}>
        <article className="card stack" style={{ padding: "clamp(20px, 5vw, 40px)", background: "var(--paper)" }}>
          <div className="kicker">Experimental tool</div>
          <h1 style={{ fontFamily: "var(--font-serif)", fontSize: "2.2rem", margin: 0 }}>Terms of Use</h1>
          <p>CanineSense AI is an experimental dog-vocalization and behavioral-observation workspace. Use it only for lawful, humane, and non-invasive observation.</p>
          <h2>Limitations</h2>
          <p>
            This local-only build stores recordings and observations on your device. It does not run the CanineSense
            classifier or produce validated behavioral inferences. Acoustic cues cannot establish a dog's intent,
            emotional state, or medical condition.
          </p>
          <p>
            Do not use the tool as a substitute for veterinary care. Consult a veterinarian about pain, sudden
            vocalization changes, breathing difficulty, or other health concerns.
          </p>
          <h2>Data and responsible use</h2>
          <p>
            You are responsible for the dog information and recordings you enter and for access to the browser
            profile where they are stored. Do not enter owner names, contact details, account credentials, or
            information about people. Do not use the app to distress or punish an animal.
          </p>
          <p>
            Use <Link to="/cookie-settings">Local Data Settings</Link> to clear the local workspace. The app is
            provided as-is, without a guarantee of availability or scientific validity.
          </p>
        </article>
      </main>
    </div>
  );
}
