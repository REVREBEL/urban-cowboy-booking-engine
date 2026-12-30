import { createRoot } from "react-dom/client";
import "@styles/theme.css";
import { TenantImageConfigProvider } from "@components/global/ui";
import { initLang } from "@lib/utils/lang";
import { initUtm } from "@lib/utils/utm";
import App from "@/App";

// Resolve language and marketing attribution before rendering or network calls.
initLang();
initUtm();

// Intentionally omit <StrictMode> so dev mounts match production call counts
// (one Mews/bootstrap request per mount in API diagnostics).
const path = window.location.pathname.replace(/\/$/, "");
const isManage = path === "/manage" || path === "/manage-editorial";
const manageVariant = path === "/manage-editorial" ? "editorial" : "classic";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

createRoot(root).render(
  <TenantImageConfigProvider>
    {isManage ? (
      <main
        className={
          manageVariant === "editorial"
            ? "photo-journey grid min-h-dvh place-items-center bg-background p-8 text-foreground"
            : "grid min-h-dvh place-items-center bg-background p-8 text-foreground"
        }
      >
        <div className="max-w-lg text-center">
          <p className="font-label text-xs uppercase tracking-widest text-muted-foreground">
            Manage Reservation · {manageVariant}
          </p>
          <p className="mt-2 font-body text-sm text-muted-foreground">
            Route shell reserved in COW-233. Reconstruction follows in COW-241.
          </p>
        </div>
      </main>
    ) : (
      <App />
    )}
  </TenantImageConfigProvider>,
);
