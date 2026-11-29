import { Link } from "react-router-dom";
import Logo from "../Logo";

export default function CookiePolicy() {
  return (
    <div className="land" style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header className="land-nav" style={{ maxWidth: 960, margin: "0 auto", width: "100%" }}>
        <Link to="/app" className="brand" style={{ textDecoration: "none", color: "inherit" }}>
          <Logo />
          <div><div className="brand-name">CanineSense</div><div className="brand-sub">Browser storage</div></div>
        </Link>
        <Link to="/app" className="btn ghost">Dashboard</Link>
      </header>
      <main style={{ maxWidth: 840, margin: "40px auto 60px", padding: "0 24px", width: "100%", flex: 1 }}>
        <article className="card stack" style={{ padding: "clamp(20px, 5vw, 40px)", background: "var(--paper)" }}>
          <div className="kicker">No cookies or trackers</div>
          <h1 style={{ fontFamily: "var(--font-serif)", fontSize: "2.2rem", margin: 0 }}>Browser Storage</h1>
          <p>
            CanineSense does not use advertising cookies, analytics cookies, or tracking pixels. It uses browser
            localStorage for dog profile details, experiment logs, and interface preferences. Audio recordings are
            stored in IndexedDB on this device.
          </p>
          <p>
            Browser storage is tied to this browser profile and is not synchronized to a server. Other people with
            access to the same browser profile may be able to view it.
          </p>
          <Link to="/cookie-settings" className="btn accent" style={{ alignSelf: "flex-start" }}>Manage or clear local data</Link>
        </article>
      </main>
    </div>
  );
}
