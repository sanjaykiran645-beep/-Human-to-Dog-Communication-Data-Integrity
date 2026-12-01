import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import ErrorBoundary from "./components/ErrorBoundary";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary fallbackTitle="CanineSense AI Application Workspace">
      <HashRouter>
        <App />
      </HashRouter>
    </ErrorBoundary>
  </React.StrictMode>
);

if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (import.meta.env.DEV || isLocalHost) {
    void navigator.serviceWorker.getRegistrations()
      .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
      .catch((error: unknown) => console.warn("Could not unregister the local service worker.", error));
    if ("caches" in window) {
      void window.caches.keys()
        .then((keys) => Promise.all(keys.filter((key) => key.startsWith("caninesense-shell-")).map((key) => window.caches.delete(key))))
        .catch((error: unknown) => console.warn("Could not clear local application caches.", error));
    }
  } else if (window.location.protocol === "https:") {
    window.addEventListener("load", () => {
      const appBase = new URL(import.meta.env.BASE_URL, document.baseURI);
      const serviceWorkerUrl = new URL("sw.js", appBase);
      navigator.serviceWorker.register(serviceWorkerUrl, { scope: appBase.pathname }).catch((error: unknown) => {
        console.warn("Could not register the application service worker.", error);
      });
    });
  }
}
