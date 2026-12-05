import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { PieApp } from "./pie/PieApp";
import { OrbApp } from "./orb/OrbApp";
import { DockApp } from "./orb/DockApp";
import { SettingsApp } from "./settings/SettingsApp";
import { AutoUpdate } from "./updates/AutoUpdate";
import { HubIconDefs } from "./ui/HubIcon";
import "./styles.css";

document.addEventListener("contextmenu", (e) => {
  const label = getCurrentWindow().label;
  if (label !== "pie") e.preventDefault();
});

function Root() {
  const label = getCurrentWindow().label;
  if (label === "pie") return <PieApp />;
  if (label === "settings") return <SettingsApp />;
  if (label === "dock") return <DockApp />;
  if (label.startsWith("orb-")) return <OrbApp />;
  return <AutoUpdate />;
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <HubIconDefs />
    <Root />
  </React.StrictMode>,
);
