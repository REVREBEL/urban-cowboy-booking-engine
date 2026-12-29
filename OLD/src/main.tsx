import { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { TenantImageConfigProvider } from "@components/global";
import "./styles/index.css";

// Load Photo Engine styles at entry so Arrive and Journal are styled immediately.
// Photo custom properties remain scoped under .photo-journey.

import "./styles/room-photo-tour.css";
import { initLang } from "./lib/lang";
import { initUtm } from "./lib/utm";


// Language resolved BEFORE rendering and any network calls (?lang= > localStorage > en):
// frozen for this load, it drives t(), Intl formats, and the Mews language.

initLang();

// UTMs captured BEFORE the URL is rewritten (otherwise lost) → attached to n8n tracking.
initUtm();

// Note: no <StrictMode> — in dev it double-invokes effects (so each
// Mews call would appear 2x in the Dev Panel). Removed for a call log faithful
// to production behavior (one call = one line).

const ManageReservation = lazy(() => import("./manage/ManageReservation").then((module) => ({ default: module.ManageReservation })));
const path = window.location.pathname.replace(/\/$/, "");
const isManage = path === "/manage" || path === "/manage-editorial";
const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");
ReactDOM.createRoot(root).render(
  <TenantImageConfigProvider>
    <Suspense fallback={null}>
      {isManage ? <ManageReservation variant={path === "/manage-editorial" ? "editorial" : "classic"} /> : <App />}
    </Suspense>
  </TenantImageConfigProvider>,
);
