import { useEffect, useState } from "react";
import { deleteWorkspaceData, getMaskedWorkspaceKey, rotateWorkspaceKey } from "../api";

const COLOR_THEMES = [
  { id: "default", name: "Studio Warm (Default)", desc: "Balanced warm acoustic studio palette", previewBg: "#f8f5f0", previewAccent: "#7c2d12" },
  { id: "white-black", name: "White & Black (Stark Monochrome)", desc: "Pure white surfaces with crisp black typography & borders", previewBg: "#ffffff", previewAccent: "#000000" },
  { id: "red-blue", name: "Red & Blue (Crimson & Cobalt)", desc: "Vibrant crimson primary actions with royal cobalt cards", previewBg: "#eff6ff", previewAccent: "#dc2626" },
  { id: "yellow-green", name: "Yellow & Green (Solar & Emerald)", desc: "Bright solar yellow highlights with deep emerald green cards", previewBg: "#fefce8", previewAccent: "#15803d" },
];

/**
 * Simple contrast helper – returns a bright text color for dark backgrounds and vice‑versa.
 */
function contrastColor(bg: string): string {
  // Convert hex to RGB
  const hex = bg.replace('#', '').substring(0, 6);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Luminance formula (per ITU‑BT.601)
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.5 ? "#000000" : "#ffffff";
}


  const [theme, setTheme] = useState<string>(() => localStorage.getItem("cs_color_theme") || "default");
  const [maskedKey, setMaskedKey] = useState<string>(() => getMaskedWorkspaceKey());
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem("cs_color_theme", theme);
    document.body.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  function handleRotateKey() {
    setErrMsg(null);
    setStatusMsg(null);
    const confirmed = window.confirm(
      "Rotating your device workspace key will disconnect this device from previous dog profiles and recordings. Continue?"
    );
    if (!confirmed) return;
    rotateWorkspaceKey();
    setMaskedKey(getMaskedWorkspaceKey());
    setStatusMsg("Device workspace key rotated. This device now uses a fresh isolated workspace.");
  }

  async function handleDeleteAllData() {
    setErrMsg(null);
    setStatusMsg(null);
    const confirmed = window.confirm(
      "Permanently delete all dog profiles, vocalization recordings, and media stored for this device workspace? This cannot be undone."
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      await deleteWorkspaceData();
      setMaskedKey(getMaskedWorkspaceKey());
      setStatusMsg("All dog profiles, recordings, and media for this workspace have been permanently deleted.");
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Could not delete workspace data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 960, margin: "0 auto" }}>
      <div className="card stack" style={{ padding: 28, borderRadius: 20 }}>
        <div>
          <h2 style={{ margin: "0 0 4px 0", fontSize: 24 }}>Appearance &amp; Color Theme</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Choose a visual theme. This preference stays in this browser.
          </p>
        </div>

        <div className="grid-2" style={{ gap: 14, marginTop: 8 }}>
          {COLOR_THEMES.map((t) => {
            const active = theme === t.id;
            const txtColor = contrastColor(t.previewBg);
            const borderColor = active ? t.previewAccent : "rgba(0,0,0,0.15)";
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                style={{
                  textAlign: "left",
                  padding: 18,
                  borderRadius: 16,
                  border: `3px solid ${active ? t.previewAccent : "rgba(0,0,0,0.15)"}`,
                  background: t.previewBg,
                  color: txtColor,
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  minWidth: 0,
                  textShadow: "0 1px 2px rgba(0,0,0,0.3)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 16, overflowWrap: "anywhere" }}>
                    {t.name} {active ? "[ACTIVE]" : ""}
                  </div>
                  <div style={{ fontSize: 12.5, marginTop: 4 }}>{t.desc}</div>
                </div>
                <div
                  style={{
                    flex: "0 0 34px",
                    width: 34,
                    height: 34,
                    borderRadius: 999,
                    background: t.previewAccent,
                    border: "2px solid #fff",
                  }}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="card stack" style={{ padding: 24, borderRadius: 18 }}>
        <div>
          <h3 style={{ margin: "0 0 6px" }}>Device Workspace &amp; Zero-Email Privacy</h3>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Your dog profiles and recordings are isolated using an anonymous cryptographic device key (no email, login, or personal data).
          </p>
        </div>

        <div style={{ fontSize: 13, padding: "10px 14px", borderRadius: 12, background: "rgba(0,0,0,0.04)" }}>
          Active Workspace Key: <code>{maskedKey}</code>
        </div>

        {statusMsg && (
          <div className="alert" style={{ background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", fontSize: 13 }}>
            {statusMsg}
          </div>
        )}
        {errMsg && <div className="alert alert-error">{errMsg}</div>}

        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleRotateKey}>
            Reset / Rotate Device Workspace Key
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={handleDeleteAllData}>
            {busy ? "Deleting..." : "Delete All My Dog Data"}
          </button>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Warning: Rotating your key clears local access to previous recordings on this device. Deleting workspace data permanently erases all dogs, recordings, and media from the backend.
        </p>
      </div>
    </div>
  );
}


  const [theme, setTheme] = useState<string>(() => localStorage.getItem("cs_color_theme") || "default");
  const [maskedKey, setMaskedKey] = useState<string>(() => getMaskedWorkspaceKey());
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem("cs_color_theme", theme);
    document.body.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  function handleRotateKey() {
    setErrMsg(null);
    setStatusMsg(null);
    const confirmed = window.confirm(
      "Rotating your device workspace key will disconnect this device from previous dog profiles and recordings. Continue?"
    );
    if (!confirmed) return;
    rotateWorkspaceKey();
    setMaskedKey(getMaskedWorkspaceKey());
    setStatusMsg("Device workspace key rotated. This device now uses a fresh isolated workspace.");
  }

  async function handleDeleteAllData() {
    setErrMsg(null);
    setStatusMsg(null);
    const confirmed = window.confirm(
      "Permanently delete all dog profiles, vocalization recordings, and media stored for this device workspace? This cannot be undone."
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      await deleteWorkspaceData();
      setMaskedKey(getMaskedWorkspaceKey());
      setStatusMsg("All dog profiles, recordings, and media for this workspace have been permanently deleted.");
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : "Could not delete workspace data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-lg" style={{ maxWidth: 960, margin: "0 auto" }}>
      <div className="card stack" style={{ padding: 28, borderRadius: 20 }}>
        <div>
          <h2 style={{ margin: "0 0 4px 0", fontSize: 24 }}>Appearance &amp; Color Theme</h2>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Choose a visual theme. This preference stays in this browser.
          </p>
        </div>

        <div className="grid-2" style={{ gap: 14, marginTop: 8 }}>
          {COLOR_THEMES.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                style={{
                  textAlign: "left",
                  padding: 18,
                  borderRadius: 16,
                  border: active ? `3px solid ${t.previewAccent}` : "1px solid rgba(0,0,0,0.15)",
                  background: t.previewBg,
                  cursor: "pointer",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  minWidth: 0,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: 16, color: "#0f172a", overflowWrap: "anywhere" }}>
                    {t.name} {active ? "[ACTIVE]" : ""}
                  </div>
                  <div style={{ fontSize: 12.5, color: "#475569", marginTop: 4 }}>{t.desc}</div>
                </div>
                <div style={{ flex: "0 0 34px", width: 34, height: 34, borderRadius: 999, background: t.previewAccent, border: "2px solid #fff" }} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="card stack" style={{ padding: 24, borderRadius: 18 }}>
        <div>
          <h3 style={{ margin: "0 0 6px" }}>Device Workspace &amp; Zero-Email Privacy</h3>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Your dog profiles and recordings are isolated using an anonymous cryptographic device key (no email, login, or personal data).
          </p>
        </div>

        <div style={{ fontSize: 13, padding: "10px 14px", borderRadius: 12, background: "rgba(0,0,0,0.04)" }}>
          Active Workspace Key: <code>{maskedKey}</code>
        </div>

        {statusMsg && (
          <div className="alert" style={{ background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0", fontSize: 13 }}>
            {statusMsg}
          </div>
        )}
        {errMsg && <div className="alert alert-error">{errMsg}</div>}

        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={handleRotateKey}
          >
            Reset / Rotate Device Workspace Key
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={handleDeleteAllData}
          >
            {busy ? "Deleting..." : "Delete All My Dog Data"}
          </button>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Warning: Rotating your key clears local access to previous recordings on this device. Deleting workspace data permanently erases all dogs, recordings, and media from the backend.
        </p>
      </div>
    </div>
  );
}
