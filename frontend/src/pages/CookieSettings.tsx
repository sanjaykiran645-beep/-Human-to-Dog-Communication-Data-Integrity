import { useState } from "react";
import { Link } from "react-router-dom";

const STORAGE_PREFIXES = ["cs_dogs_v1_", "cs_recs_v1_", "cs_comm_v1_", "cs_experiment_", "cs_saved_history_"];
const PREFERENCE_KEYS = ["cs_color_theme", "cs_onboarding_done", "cs_cookie_consent"];

function deleteAudioDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase("caninesense_local_media");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error("Could not clear locally stored audio."));
    request.onblocked = () => reject(new Error("Close other CanineSense tabs before clearing local audio."));
  });
}

export default function CookieSettings() {
  const [message, setMessage] = useState("");

  async function clearWorkspace() {
    if (!window.confirm("Permanently clear all CanineSense dog profiles, recordings, experimental logs, and preferences from this browser?")) return;
    try {
      await deleteAudioDatabase();
      for (const key of Object.keys(localStorage)) {
        if (STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
      }
      PREFERENCE_KEYS.forEach((key) => localStorage.removeItem(key));
      setMessage("Local CanineSense data has been cleared.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not clear all local data.");
    }
  }

  return (
    <main className="card stack" style={{ maxWidth: 760, margin: "32px auto", padding: "clamp(18px, 5vw, 32px)" }}>
      <div className="kicker">On this device only</div>
      <h1 style={{ margin: 0 }}>Local Data Settings</h1>
      <p className="muted" style={{ margin: 0 }}>
        Dog profiles, recordings, analysis records, and experimental logs stay in this browser profile. No account or email is used.
      </p>
      {message && <div role="status" className="alert">{message}</div>}
      <button type="button" className="btn btn-danger" onClick={clearWorkspace} style={{ alignSelf: "flex-start" }}>
        Clear all local workspace data
      </button>
      <Link to="/cookie-policy">Read about browser storage</Link>
    </main>
  );
}
