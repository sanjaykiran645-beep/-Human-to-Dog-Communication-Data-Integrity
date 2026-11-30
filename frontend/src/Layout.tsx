import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import Logo from "./Logo";
import ComplianceModal from "./components/ComplianceModal";

const links = [
  { to: "/app", label: "Dashboard", icon: IconHome, end: true, group: "core" },
  { to: "/app/analyze", label: "Analyze", icon: IconWave, end: false, group: "core" },
  { to: "/app/communicate", label: "Communicate", icon: IconSpeak, end: false, group: "core" },
  { to: "/app/experiments", label: "Validation Lab", icon: IconFlask, end: false, group: "core" },
  { to: "/app/dogs", label: "Dog profiles", icon: IconDog, end: false, group: "library" },
  { to: "/app/history", label: "History", icon: IconClock, end: false, group: "library" },
  { to: "/app/analytics", label: "Analytics", icon: IconChart, end: false, group: "library" },
  { to: "/app/settings", label: "Settings", icon: IconGear, end: false, group: "system" },
];

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/app": {
    title: "Acoustic Lab Overview",
    subtitle: "Profiles and recordings isolated to this workspace key",
  },
  "/app/analyze": {
    title: "Audio Recorder & Analyzer",
    subtitle: "Record, upload, and review experimental acoustic analysis",
  },
  "/app/communicate": {
    title: "Experimental Sound Lab",
    subtitle: "Synthetic audio is experimental and does not establish canine comprehension",
  },
  "/app/experiments": {
    title: "Engine B · Behavioural Validation Lab",
    subtitle: "Experimental observations scoped to this workspace",
  },
  "/app/dogs": {
    title: "Canine Profiles",
    subtitle: "Manage dog profiles in this private workspace",
  },
  "/app/history": {
    title: "Recording Archive",
    subtitle: "Review recordings and analysis from this workspace",
  },
  "/app/analytics": {
    title: "Corpus Analytics & Model Card",
    subtitle: "Vocalization frequency breakdown and transparent model documentation",
  },
  "/app/settings": {
    title: "App Preferences",
    subtitle: "Appearance and local app preferences",
  },
};

export default function Layout() {
  if (typeof document !== "undefined") {
    const savedTheme = localStorage.getItem("cs_color_theme") || "default";
    document.body.setAttribute("data-theme", savedTheme);
    document.documentElement.setAttribute("data-theme", savedTheme);
  }
  const loc = useLocation();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const onboardingKey = "cs_onboarding_done";
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    const done = localStorage.getItem(onboardingKey) === "1" || localStorage.getItem("cs_onboarding_done") === "1";
    const isDashboard = loc.pathname === "/app" || loc.pathname === "/app/";
    return !done && isDashboard;
  });

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && showWelcome) {
        localStorage.setItem(onboardingKey, "1");
        localStorage.setItem("cs_onboarding_done", "1");
        setShowWelcome(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showWelcome, onboardingKey]);

  function dismissWelcome() {
    localStorage.setItem(onboardingKey, "1");
    localStorage.setItem("cs_onboarding_done", "1");
    setShowWelcome(false);
  }

  function handleHeaderSearch(e: FormEvent) {
    e.preventDefault();
    const q = searchText.trim();
    if (q) {
      nav(`/app/history?q=${encodeURIComponent(q)}`);
    } else {
      nav("/app/history");
    }
  }

  const meta = PAGE_META[loc.pathname] || PAGE_META["/app"];
  const coreLinks = links.filter((l) => l.group === "core");
  const libLinks = links.filter((l) => l.group === "library");
  const systemLinks = links.filter((l) => l.group === "system");

  return (
    <div className="app">
      {open && <button className="scrim" aria-label="Close menu" type="button" onClick={() => setOpen(false)} />}

      <aside className={`sidebar ${open ? "open" : ""}`}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <Link
            to="/app"
            className="brand"
            style={{ textDecoration: "none", color: "inherit" }}
            aria-label="CanineSense AI Dashboard"
            onClick={() => setOpen(false)}
          >
            <Logo size={36} />
            <div>
              <div className="brand-name">CanineSense</div>
              <div className="brand-sub">Acoustic Lab</div>
            </div>
          </Link>
          <button
            type="button"
            className="mobile-close-btn"
            aria-label="Close navigation menu"
            onClick={() => setOpen(false)}
            style={{
              background: "none",
              border: "none",
              fontSize: "1.5rem",
              lineHeight: 1,
              cursor: "pointer",
              color: "var(--ink)",
              padding: "4px 8px",
            }}
          >
            ×
          </button>
        </div>

        <nav aria-label="Primary navigation">
          <div className="sidebar-section-label">Acoustic Engines</div>
          {coreLinks.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <l.icon />
              {l.label}
            </NavLink>
          ))}

          <div className="sidebar-section-label">Corpus &amp; Profiles</div>
          {libLinks.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <l.icon />
              {l.label}
            </NavLink>
          ))}

          <div className="sidebar-section-label">System</div>
          {systemLinks.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              onClick={() => setOpen(false)}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <l.icon />
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="side-foot">
          <div className="side-actions">
            <Link to="/app/settings" className="btn ghost" onClick={() => setOpen(false)}>
              Preferences
            </Link>
          </div>
          <div className="side-legal-links" style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap", fontSize: "0.75rem", color: "var(--muted)" }}>
            <Link to="/privacy-policy" onClick={() => setOpen(false)} style={{ color: "inherit" }}>Privacy</Link>
            <span>·</span>
            <Link to="/terms-of-service" onClick={() => setOpen(false)} style={{ color: "inherit" }}>Terms</Link>
            <span>·</span>
            <Link to="/cookie-settings" onClick={() => setOpen(false)} style={{ color: "inherit" }}>Cookies</Link>
            <span>·</span>
            <Link to="/contact" onClick={() => setOpen(false)} style={{ color: "inherit" }}>Project info</Link>
          </div>
        </div>
      </aside>

      <main className="main">
        {/* Top Header Bar */}
        <header className="app-header">
          <div className="app-header-left">
            <button className="menu-btn" type="button" onClick={() => setOpen(true)} aria-label="Open menu">
              Menu
            </button>
            <div className="app-header-titles">
              <div className="app-header-crumb">{meta.subtitle}</div>
              <div className="app-header-title">{meta.title}</div>
            </div>
          </div>

          <div className="app-header-right">
            <form className="header-search" onSubmit={handleHeaderSearch} role="search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                type="search"
                placeholder="Search vocalizations…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                aria-label="Search vocalizations and recordings"
              />
            </form>

            {import.meta.env.VITE_ANDROID_APK_AVAILABLE !== "false" && (
              <a
                href="https://github.com/sanjaykiran645-beep/-Human-to-Dog-Communication-Data-Integrity/releases/latest/download/CanineSense_AI_latest.apk"
                target="_blank"
                rel="noopener noreferrer"
                download="CanineSense_AI_latest.apk"
                className="btn ghost"
                style={{ padding: "6px 12px", fontSize: "0.78rem", whiteSpace: "nowrap" }}
                title="Download signed CanineSense AI Android APK (v1.1.0)"
              >
                Download APK
              </a>
            )}

            <button
              type="button"
              className="header-icon-btn"
              title="Open CanineSense AI Welcome Guide"
              aria-label="Open CanineSense AI Welcome Guide"
              onClick={() => setShowWelcome(true)}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <circle cx="12" cy="12" r="9" />
                <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5M12 16.5h.01" />
              </svg>
            </button>

            <Link to="/app/settings" className="header-status-chip" title="Private workspace status and settings">
              <span className="header-status-dot" aria-hidden="true" />
              <span>Private</span>
            </Link>

            <Link to="/app/dogs" className="header-workspace-chip" title="Workspace dog profiles">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M4 11c2-5 6-6 8-6 2 0 3 1 5 1 2 0 3-2 3-2v6c0 5-3 9-8 9s-8-4-8-8z" />
              </svg>
              <span>My Dogs</span>
            </Link>
          </div>
        </header>

        <Outlet />
      </main>

      {/* Mandatory Terms of Service & Scientific Disclaimers Compliance Gatekeeper */}
      <ComplianceModal />

      {/* Onboarding Welcome Modal */}
      {showWelcome && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-modal-title"
          data-testid="welcome-modal"
        >
          <div className="welcome-modal">
            <div className="welcome-modal-hero">
              <div>
                <div className="kicker">Welcome to CanineSense AI</div>
                <h2 id="welcome-modal-title" style={{ fontSize: "1.65rem", margin: "4px 0 8px" }}>
                  Your dog-only bioacoustic lab is ready
                </h2>
                <p style={{ margin: 0, maxWidth: "56ch", fontSize: "0.93rem" }}>
                  This workspace is isolated by a browser-generated X-Workspace-Key. No account, email, password, or
                  bearer-token sign-in is required. Audio and profile requests are scoped to that key.
                </p>
              </div>
              <button
                type="button"
                className="welcome-close-btn"
                aria-label="Close welcome dialog"
                data-testid="welcome-close"
                onClick={dismissWelcome}
              >
                ×
              </button>
            </div>

            <div className="welcome-modal-body">
              <div className="welcome-steps">
                <div className="welcome-step">
                  <div className="welcome-step-num">01 · AUDIO ANALYSIS</div>
                  <h3>Record or Upload Dog Audio</h3>
                  <p>
                    Analyze vocalizations with the configured backend when available. Acoustic interpretations are
                    experimental and are not veterinary diagnoses.
                  </p>
                </div>
                <div className="welcome-step">
                  <div className="welcome-step-num">02 · EXPERIMENTS</div>
                  <h3>Log Observations</h3>
                  <p>
                    Create dog-focused experimental logs and pseudonymous review notes within this workspace.
                  </p>
                </div>
                <div className="welcome-step">
                  <div className="welcome-step-num">03 · WORKSPACE PROFILES</div>
                  <h3>Dog Profiles &amp; Archive</h3>
                  <p>
                    Add profiles, review recordings, or clear this workspace in Settings.
                  </p>
                </div>
              </div>

              <div className="welcome-modal-foot">
                <span className="tiny">
                  Tip: You can reopen this guide anytime using the <strong>?</strong> button in the top header.
                </span>
                <div className="row" style={{ gap: 10 }}>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => {
                      dismissWelcome();
                      nav("/app/analyze");
                    }}
                  >
                    Analyze First Recording
                  </button>
                  <button
                    type="button"
                    className="btn accent"
                    data-testid="welcome-get-started"
                    onClick={dismissWelcome}
                  >
                    Get Started
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Ico({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d={d} />
    </svg>
  );
}
function IconHome() {
  return <Ico d="M4 11l8-7 8 7v9H4z" />;
}
function IconWave() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M3 12h3l2-6 4 12 3-8 2 2h4" />
    </svg>
  );
}
function IconSpeak() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 8h8v8H4l-2 3V8h2zM14 9c1.5 1 1.5 5 0 6M17 7c2.5 2 2.5 8 0 10" />
    </svg>
  );
}
function IconFlask() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M10 2v7.31L4.1 19.34A2 2 0 0 0 5.8 22h12.4a2 2 0 0 0 1.7-2.66L14 9.31V2" />
      <path d="M8.5 2h7M7 16h10" />
    </svg>
  );
}
function IconDog() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4 11c2-5 6-6 8-6 2 0 3 1 5 1 2 0 3-2 3-2v6c0 5-3 9-8 9s-8-4-8-8z" />
    </svg>
  );
}
function IconClock() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v5l3 2" />
    </svg>
  );
}
function IconChart() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M5 19V9M12 19V5M19 19v-7" />
    </svg>
  );
}
function IconGear() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.5 5.5l1.5 1.5M17 17l1.5 1.5M18.5 5.5 17 7M7 17l-1.5 1.5" />
    </svg>
  );
}
