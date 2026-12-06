import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeLinksToBrowser } from "../lib/dom";
import { Hub } from "./Hub";
import "../settings/settings.css";
import "./hub.css";

routeLinksToBrowser();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Hub />
  </StrictMode>,
);
