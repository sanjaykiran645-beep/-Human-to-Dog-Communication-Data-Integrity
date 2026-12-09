import { useEffect, useState, lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ComponentType } from "react";
import { warmupBackend } from "./api";
import Layout from "./Layout";
import Dashboard from "./pages/Dashboard";
const Analyze = lazyWithRetry(() => import("./pages/Analyze"));
const Communicate = lazyWithRetry(() => import("./pages/Communicate"));
const ValidationLab = lazyWithRetry(() => import("./pages/ValidationLab"));
const Dogs = lazyWithRetry(() => import("./pages/Dogs"));
const History = lazyWithRetry(() => import("./pages/History"));
const Analytics = lazyWithRetry(() => import("./pages/Analytics"));
const Settings = lazyWithRetry(() => import("./pages/Settings"));
import PrivacyPolicy from "./pages/PrivacyPolicy";
import TermsOfService from "./pages/TermsOfService";
import RefundPolicy from "./pages/RefundPolicy";
import CookiePolicy from "./pages/CookiePolicy";
import CookieSettings from "./pages/CookieSettings";
import Contact from "./pages/Contact";
import DataDeletion from "./pages/DataDeletion";
import NotFound from "./pages/NotFound";
import CookieBanner from "./components/CookieBanner";

const CHUNK_RELOAD_KEY = "cs_lazy_chunk_reload_attempted";

function clearChunkReloadMarker() {
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch (error) {
    console.warn("Could not clear the lazy chunk reload marker.", error);
  }
}

function lazyWithRetry<T extends ComponentType>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const module = await load();
      clearChunkReloadMarker();
      return module;
    } catch (firstError) {
      await new Promise((resolve) => window.setTimeout(resolve, 200));
      try {
        const module = await load();
        clearChunkReloadMarker();
        return module;
      } catch (retryError) {
        let alreadyReloaded: boolean;
        try {
          alreadyReloaded = sessionStorage.getItem(CHUNK_RELOAD_KEY) === "1";
        } catch (storageError) {
          console.error("Could not safely retry a failed page chunk.", storageError);
          throw retryError || firstError;
        }
        if (alreadyReloaded) throw retryError || firstError;
        try {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
        } catch (storageError) {
          console.error("Could not safely retry a failed page chunk.", storageError);
          throw retryError || firstError;
        }
        window.location.reload();
        return new Promise<never>(() => {});
      }
    }
  });
}

// Main application component
export default function App() {
  const loc = useLocation();
  const [wakingUp, setWakingUp] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void warmupBackend((waking) => setWakingUp(waking), controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const meta = ROUTE_TITLES[loc.pathname] || {
      title: "404 · Page Not Found · CanineSense AI",
      desc: "Page not found. Return to CanineSense AI bioacoustic canine intelligence platform.",
    };
    document.title = meta.title;
    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement("meta");
      metaDesc.setAttribute("name", "description");
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute("content", meta.desc);
    window.scrollTo(0, 0);
  }, [loc.pathname]);

  return (
    <>
      {wakingUp && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            bottom: 16,
            right: 16,
            zIndex: 9999,
            background: "#1e1b18",
            color: "#ffffff",
            padding: "10px 16px",
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 600,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.22)",
            border: "1px solid rgba(255, 255, 255, 0.16)",
          }}
        >
          Waking up bioacoustic engine…
        </div>
      )}
      <Routes>
        <Route path="/" element={<Navigate to="/app" replace />} />
        {/* Legal, Privacy & Compliance Public Routes */}
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/terms-of-service" element={<TermsOfService />} />
        <Route path="/refund-policy" element={<RefundPolicy />} />
        <Route path="/cookie-policy" element={<CookiePolicy />} />
        <Route path="/cookie-settings" element={<CookieSettings />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/data-deletion" element={<DataDeletion />} />
        {/* Workspace-key isolated application */}
        <Route path="/app" element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="analyze" element={<Suspense fallback={<div role="status">Loading audio tools…</div>}><Analyze /></Suspense>} />
          <Route path="communicate" element={<Suspense fallback={<div role="status">Loading communication lab…</div>}><Communicate /></Suspense>} />
          <Route path="experiments" element={<Suspense fallback={<div role="status">Loading validation lab…</div>}><ValidationLab /></Suspense>} />
          <Route path="dogs" element={<Suspense fallback={<div role="status">Loading dog profiles…</div>}><Dogs /></Suspense>} />
          <Route path="history" element={<Suspense fallback={<div>Loading History…</div>}><History /></Suspense>} />
          <Route path="analytics" element={<Suspense fallback={<div>Loading Analytics…</div>}><Analytics /></Suspense>} />
          <Route path="settings" element={<Suspense fallback={<div>Loading Settings…</div>}><Settings /></Suspense>} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
      <CookieBanner />
    </>
  );
}

const ROUTE_TITLES: Record<string, { title: string; desc: string }> = {
  "/": {
    title: "CanineSense AI · Bioacoustic Canine Intelligence",
    desc: "A private, workspace-key isolated application for canine vocalization recordings and analysis.",
  },
  "/app": {
    title: "Dashboard · CanineSense AI Acoustic Lab",
    desc: "Private workspace dashboard for dog profiles, vocalization recordings, and experimental analysis.",
  },
  "/app/analyze": {
    title: "Engine A · Acoustic Vocalization Analysis · CanineSense AI",
    desc: "Record or select dog audio for experimental acoustic analysis in your private workspace.",
  },
  "/app/communicate": {
    title: "Canine Reference Library · CanineSense AI",
    desc: "Browse original validated canine reference recordings without generated or transformed playback.",
  },
  "/app/experiments": {
    title: "Engine B · Behavioural Validation Lab · CanineSense AI",
    desc: "Store dog-focused experimental observations locally; these are not validated scientific findings.",
  },
  "/app/dogs": {
    title: "Canine Profiles · CanineSense AI",
    desc: "Manage dog profiles isolated to your private CanineSense workspace.",
  },
  "/app/history": {
    title: "Recording Archive · CanineSense AI",
    desc: "Review dog vocalization recordings and analysis in your private workspace.",
  },
  "/app/analytics": {
    title: "Corpus Analytics & Model Card · CanineSense AI",
    desc: "Inspect vocalization frequency distributions, model cards, and transparent evaluation metrics.",
  },
  "/app/settings": {
    title: "Preferences · CanineSense AI",
    desc: "Manage local app preferences and device-stored dog data.",
  },
  "/privacy-policy": {
    title: "Privacy Policy · CanineSense AI",
    desc: "Learn how this local-only workspace stores dog profiles, recordings, and experimental logs.",
  },
  "/terms-of-service": {
    title: "Terms of Service · CanineSense AI",
    desc: "Terms governing use of the CanineSense AI bioacoustic research platform and veterinary disclaimers.",
  },
  "/refund-policy": {
    title: "Refund Policy · CanineSense AI",
    desc: "Billing and refund transparency policy for CanineSense AI open-access tools.",
  },
  "/cookie-policy": {
    title: "Cookie Policy · CanineSense AI",
    desc: "Detailed inventory of browser storage and cookies used by CanineSense AI.",
  },
  "/cookie-settings": {
    title: "Cookie Settings · CanineSense AI",
    desc: "Clear dog profiles, recordings, and experimental logs stored on this device.",
  },
  "/contact": {
    title: "Project information · CanineSense AI",
    desc: "Project repository information.",
  },
  "/data-deletion": {
    title: "Manage dog data · CanineSense AI",
    desc: "Manage locally stored dog profiles and recordings.",
  },
};