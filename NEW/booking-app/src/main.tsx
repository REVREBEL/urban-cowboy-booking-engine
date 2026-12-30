import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@styles/theme.css";

// The booking shell is reconstructed in the next implementation slice.
createRoot(document.getElementById("root")!).render(<StrictMode />);
