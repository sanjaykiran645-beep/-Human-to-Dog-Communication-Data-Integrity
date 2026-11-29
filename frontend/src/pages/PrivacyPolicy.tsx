import { Link } from "react-router-dom";
import Logo from "../Logo";

export default function PrivacyPolicy() {
  return (
    <div className="land" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="land-nav" style={{ maxWidth: 960, margin: "0 auto", width: "100%" }}>
        <Link to="/app" className="brand" style={{ textDecoration: "none", color: "inherit" }}>
          <Logo />
          <div><div className="brand-name">CanineSense</div><div className="brand-sub">Privacy</div></div>
        </Link>
        <Link to="/app" className="btn ghost">Dashboard</Link>
      </header>
      <main style={{ maxWidth: 840, margin: "40px auto 60px", padding: "0 24px", width: "100%", flex: 1 }}>
        <article className="card stack" style={{ padding: "clamp(20px, 5vw, 40px)", background: "var(--paper)" }}>
          <div className="kicker">Dog-only, local-first workspace</div>
          <h1 style={{ fontFamily: "var(--font-serif)", fontSize: "2.2rem", margin: 0 }}>Privacy Policy</h1>
          <p className="muted" style={{ margin: 0 }}>Last updated: 2026-01-21</p>
          <p>
            This build stores dog profiles, experimental logs, analysis records, and audio in this browser on this
            device. It does not send those records to a CanineSense API, and it does not request owner names,
            contact details, account credentials, or email addresses.
          </p>
          <h2>Information stored locally</h2>
          <ul>
            <li>Dog profile details you enter, such as name, breed, age, sex, and weight.</li>
            <li>Audio clips you choose to record or upload, plus their filenames and local analysis status.</li>
            <li>Optional experimental observations and app preferences.</li>
          </ul>
          <p>
            Structured records use browser storage, while recording audio is stored in IndexedDB. Anyone with access
            to this browser profile may be able to access this data. Do not enter information you do not want stored
            on this device. Browser storage can be cleared in <Link to="/cookie-settings">Local Data Settings</Link>.
          </p>
          <h2>Audio and analysis</h2>
          <p>
            Microphone access is requested only after you start a recording. This local-only build saves the selected
            audio but does not run the server classifier or derive a behavioral interpretation. It does not transmit
            recordings to external AI services.
          </p>
          <h2>Retention and deletion</h2>
          <p>
            Local data remains in the browser until you delete individual dog profiles or recordings, clear the
            workspace from Local Data Settings, or clear this site's browser data. Removing the app from a device may
            not clear its browser storage.
          </p>
          <p>
            The app uses no advertising or analytics trackers. For project feedback, use the public issue tracker
            without including personal or sensitive data.
          </p>
          <a href="https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity/issues" target="_blank" rel="noopener noreferrer">
            Project issue tracker
          </a>
        </article>
      </main>
    </div>
  );
}
