import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo";
import "@fontsource-variable/oxanium";
import "./styles/base.css";
import "./styles.css";
import "./styles/analysis-legacy.css";
import "./styles/hud.css";
import "./styles/analysis.css";
import "./styles/controls.css";
import "./styles/inspector.css";
import "./styles/diagnostics.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
