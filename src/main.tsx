import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/plus-jakarta-sans/latin-400.css";
import "@fontsource/plus-jakarta-sans/latin-500.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-800.css";
import App from "./App";
import "./tokens.css";
import "./style.css";
import "./studio.css";
import "./finance-ui.css";
import "./accounts.css";
import "./system.css";
import { initializeLocale } from "./i18n";
import { installValidation } from "./i18n/validation";
initializeLocale();
installValidation();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  navigator.serviceWorker
    .register("/sw.js")
    .catch((error) =>
      console.warn(
        "[FinCheck PWA] Public offline shell registration failed:",
        error.name,
      ),
    );
