import { Link } from "react-router-dom";
import Logo from "../Logo";

export default function Contact() {
  return (
    <div className="land" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="land-nav" style={{ maxWidth: 960, margin: "0 auto", width: "100%" }}>
        <Link to="/app" className="brand" style={{ textDecoration: "none", color: "inherit" }}>
          <Logo />
          <div>
            <div className="brand-name">CanineSense</div>
            <div className="brand-sub">Project information</div>
          </div>
        </Link>
        <Link to="/app" className="btn ghost">Dashboard</Link>
      </header>

      <main style={{ maxWidth: 840, margin: "40px auto 60px", padding: "0 24px", width: "100%", flex: 1 }}>
        <article className="card" style={{ padding: "clamp(20px, 5vw, 40px)", background: "var(--paper)" }}>
          <div className="kicker">CanineSense AI</div>
          <h1 style={{ fontFamily: "var(--font-serif)", fontSize: "2.2rem", marginTop: 8, marginBottom: 8 }}>
            Project information
          </h1>
          <p style={{ color: "var(--muted)", marginBottom: 24 }}>
            This dog-only acoustic tool does not collect owner names, contact details, or account credentials.
            Share project feedback through the public repository issue tracker without including personal or sensitive data.
          </p>
          <a
            href="https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity/issues"
            target="_blank"
            rel="noopener noreferrer"
            className="btn accent"
          >
            Open project issue tracker
          </a>
        </article>
      </main>
    </div>
  );
}
