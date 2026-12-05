import { useEffect, useState, type CSSProperties } from "react";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { confirm as confirmDialog, open } from "@tauri-apps/plugin-dialog";
import type { Update } from "@tauri-apps/plugin-updater";
import { api } from "../api";
import type { AppConfig, DockOrientation, IconTheme } from "../types";
import { checkForUpdate, installUpdate, type UpdateStatus } from "../updates";
import { BUILTIN_HUB_ICONS, HubIcon } from "../ui/HubIcon";
import {
  AlignCenterIcon,
  AlignMiddleIcon,
  CheckIcon,
  CloseIcon,
  DistributeHIcon,
  DistributeVIcon,
  DownloadIcon,
  ImageIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from "../ui/UiIcons";

type ArrangeMode = "distribute-horizontal" | "distribute-vertical" | "middle" | "center";
type SavedPrefs = { accent: string; dwellMs: number; autoUpdate: boolean };

export function SettingsApp() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [savedPrefs, setSavedPrefs] = useState<SavedPrefs | null>(null);
  const [auto, setAuto] = useState(false);
  const [status, setStatus] = useState("");
  const [statusOk, setStatusOk] = useState(false);
  const [version, setVersion] = useState("");
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [updateError, setUpdateError] = useState("");
  const [pendingUpdate, setPendingUpdate] = useState<Update | null>(null);
  const [iconHubId, setIconHubId] = useState<string | null>(null);
  const [selectedHubIds, setSelectedHubIds] = useState<string[]>([]);

  useEffect(() => {
    void api.getConfig().then((next) => {
      setCfg(next);
      setSavedPrefs({ accent: next.accent, dwellMs: next.dwellMs, autoUpdate: next.autoUpdate });
      setSelectedHubIds(next.hubs.map((hub) => hub.id));
    });
    void isEnabled().then(setAuto);
    void getVersion().then(setVersion);
    let unlisten: (() => void) | undefined;
    void listen<AppConfig>("config-updated", (event) => {
      setCfg(event.payload);
      setSavedPrefs({
        accent: event.payload.accent,
        dwellMs: event.payload.dwellMs,
        autoUpdate: event.payload.autoUpdate,
      });
      setSelectedHubIds((prev) => {
        const available = new Set(event.payload.hubs.map((hub) => hub.id));
        const kept = prev.filter((id) => available.has(id));
        return kept.length ? kept : event.payload.hubs.map((hub) => hub.id);
      });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  if (!cfg) {
    return <div className="settings" />;
  }

  function flashStatus(msg: string, ok = false) {
    setStatus(msg);
    setStatusOk(ok);
  }

  async function save() {
    if (!cfg) return;
    const next = await api.saveSettings(cfg.dwellMs, cfg.accent, cfg.autoUpdate);
    setCfg(next);
    setSavedPrefs({ accent: next.accent, dwellMs: next.dwellMs, autoUpdate: next.autoUpdate });
    flashStatus("Preferences saved", true);
    window.setTimeout(() => {
      setStatus("");
      setStatusOk(false);
    }, 1800);
  }

  async function createHub() {
    flashStatus("Creating halo…");
    try {
      const hub = await api.createHub();
      setCfg(await api.getConfig());
      setSelectedHubIds((prev) => [...prev, hub.id]);
      flashStatus("Halo created — editor opened", true);
    } catch (error) {
      flashStatus(`Could not create halo: ${String(error)}`);
    }
  }

  async function editHub(id: string) {
    flashStatus("");
    try {
      await api.openPie(id, true);
    } catch (error) {
      flashStatus(`Could not open halo: ${String(error)}`);
    }
  }

  async function setHubAccent(id: string, accent: string) {
    try {
      setCfg(await api.setHubAccent(id, accent));
      flashStatus("Halo color updated", true);
    } catch (error) {
      flashStatus(`Could not change halo color: ${String(error)}`);
    }
  }

  async function chooseBuiltinIcon(icon: string | null) {
    if (!iconHubId) return;
    try {
      setCfg(await api.setHubIcon(iconHubId, icon ? `builtin:${icon}` : null));
      setIconHubId(null);
      flashStatus(icon ? "Halo icon updated" : "Halo icon removed", true);
    } catch (error) {
      flashStatus(`Could not change halo icon: ${String(error)}`);
    }
  }

  async function chooseCustomIcon() {
    if (!iconHubId) return;
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Choose a halo icon",
        filters: [{ name: "Images", extensions: ["svg", "ico", "jpg", "jpeg", "png"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      setCfg(await api.importHubIcon(iconHubId, selected));
      setIconHubId(null);
      flashStatus("Custom halo icon saved", true);
    } catch (error) {
      flashStatus(`Could not use that icon: ${String(error)}`);
    }
  }

  async function deleteHub(id: string, name: string) {
    const confirmed = await confirmDialog(`Delete “${name}” and all of its shortcuts?`, {
      title: "Delete halo",
      kind: "warning",
      okLabel: "Delete",
      cancelLabel: "Cancel",
    });
    if (!confirmed) return;
    try {
      setCfg(await api.deleteHub(id));
      setSelectedHubIds((prev) => prev.filter((hubId) => hubId !== id));
      flashStatus("Halo deleted", true);
    } catch (error) {
      flashStatus(`Could not delete halo: ${String(error)}`);
    }
  }

  function toggleHubSelection(id: string) {
    setSelectedHubIds((prev) =>
      prev.includes(id) ? prev.filter((hubId) => hubId !== id) : [...prev, id],
    );
  }

  function selectAllHubs() {
    if (!cfg) return;
    setSelectedHubIds(cfg.hubs.map((hub) => hub.id));
  }

  async function arrangeSelected(mode: ArrangeMode) {
    const ids = selectedHubIds.length ? selectedHubIds : cfg?.hubs.map((hub) => hub.id) ?? [];
    if (!ids.length) {
      flashStatus("Create a halo first");
      return;
    }
    try {
      setCfg(await api.arrangeHubs(ids, mode));
      flashStatus(
        mode === "distribute-horizontal"
          ? "Distributed horizontally"
          : mode === "distribute-vertical"
            ? "Distributed vertically"
            : mode === "middle"
              ? "Aligned to middle"
              : "Aligned to center",
        true,
      );
    } catch (error) {
      flashStatus(`Could not arrange halos: ${String(error)}`);
    }
  }

  async function updateDockLayout(dockMode: boolean, dockOrientation: DockOrientation) {
    try {
      const next = await api.setDockLayout(dockMode, dockOrientation);
      setCfg(next);
      flashStatus(
        dockMode
          ? `Unified ${dockOrientation} dock enabled`
          : "Switched to free-floating orbs",
        true,
      );
    } catch (error) {
      flashStatus(`Could not update layout: ${String(error)}`);
    }
  }

  async function checkForUpdates() {
    setUpdateError("");
    setPendingUpdate(null);
    try {
      setPendingUpdate(await checkForUpdate(setUpdateStatus));
    } catch (error) {
      setUpdateError(`Update check failed: ${String(error)}`);
    }
  }

  async function installPendingUpdate() {
    if (!pendingUpdate) return;
    setUpdateError("");
    try {
      await installUpdate(pendingUpdate, setUpdateStatus);
    } catch (error) {
      setUpdateError(`Update installation failed: ${String(error)}`);
    }
  }

  async function updateIconTheme(iconTheme: IconTheme) {
    try {
      const next = await api.setIconTheme(iconTheme);
      setCfg(next);
      flashStatus(`Icon style set to ${iconTheme}`, true);
    } catch (error) {
      flashStatus(`Could not update icon style: ${String(error)}`);
    }
  }

  function updateLabel() {
    if (updateError) return updateError;
    if (!updateStatus) return version ? `Current version ${version}` : "Ready to check";
    switch (updateStatus.phase) {
      case "checking":
        return "Checking for updates…";
      case "current":
        return `Halo ${version} is up to date.`;
      case "available":
        return `Halo ${updateStatus.version} is available.`;
      case "downloading":
        return updateStatus.percent == null
          ? `Downloading Halo ${updateStatus.version}…`
          : `Downloading Halo ${updateStatus.version} — ${updateStatus.percent}%`;
      case "installing":
        return `Installing Halo ${updateStatus.version}…`;
    }
  }

  const allSelected = cfg.hubs.length > 0 && selectedHubIds.length === cfg.hubs.length;
  const canArrange = selectedHubIds.length > 0 || cfg.hubs.length > 0;
  const canDistribute = (selectedHubIds.length || cfg.hubs.length) >= 2;
  const isDirty =
    savedPrefs !== null &&
    (savedPrefs.accent !== cfg.accent ||
      savedPrefs.dwellMs !== cfg.dwellMs ||
      savedPrefs.autoUpdate !== cfg.autoUpdate);

  const rangeStyle = {
    "--attr-min": 80,
    "--attr-max": 600,
    "--control-value": cfg.dwellMs,
  } as CSSProperties;

  return (
    <div
      className="settings"
      data-icon-theme={cfg.iconTheme ?? "fluent"}
      style={{ ["--accent" as string]: cfg.accent }}
    >
      <header className="settings-header">
        <div className="settings-brand">
          <div className="orbit-logo" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
              <defs>
                <linearGradient id="halo-arc-a" x1="4" y1="6" x2="22" y2="28" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#7ee8fa" />
                  <stop offset="100%" stopColor="var(--accent)" />
                </linearGradient>
                <linearGradient id="halo-arc-b" x1="28" y1="26" x2="10" y2="4" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#a78bfa" />
                  <stop offset="100%" stopColor="#6366f1" />
                </linearGradient>
              </defs>
              <path d="M22.5 7.2A11 11 0 0 0 7.2 22.5 11.4 11.4 0 0 1 18.8 6.4c1.4.1 2.6.4 3.7.8Z" fill="url(#halo-arc-a)" />
              <path d="M9.5 24.8A11 11 0 0 0 24.8 9.5a11.4 11.4 0 0 1-11.6 16.1c-1.4-.1-2.6-.4-3.7-.8Z" fill="url(#halo-arc-b)" />
            </svg>
          </div>
          <div>
            <h1>
              Halo
              {version && <span className="version-pill tabular">v{version}</span>}
            </h1>
            <p>Desktop halos. Hover to open, click to launch.</p>
          </div>
        </div>
      </header>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              Desktop halos
              <span className="count-badge tabular">{cfg.hubs.length}</span>
            </h2>
            <p className="card-subtitle">
              {cfg.hubs.length
                ? "Double-click the tray icon anytime to return here."
                : "Create your first halo to get started."}
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => void createHub()}>
            <PlusIcon size={14} />
            New halo
          </button>
        </div>

        {cfg.hubs.length === 0 ? (
          <div className="hub-empty">
            No halos yet. Click <strong>New halo</strong> to place one on your desktop.
          </div>
        ) : (
          <div className="hub-list">
            {cfg.hubs.map((hub) => {
              const isSelected = selectedHubIds.includes(hub.id);
              const count = hub.items.length;
              return (
                <div
                  className={`hub-row ${isSelected ? "selected" : ""}`}
                  key={hub.id}
                  style={{ ["--accent" as string]: hub.accent }}
                >
                  {!cfg.dockMode && (
                    <input
                      type="checkbox"
                      className="chk"
                      aria-label={`Select ${hub.name}`}
                      title={`Select ${hub.name}`}
                      checked={isSelected}
                      onChange={() => toggleHubSelection(hub.id)}
                    />
                  )}
                  <span className="hub-dot">
                    <HubIcon
                      icon={hub.icon}
                      fallback={hub.name.trim().slice(0, 1).toUpperCase() || "O"}
                    />
                  </span>
                  <div className="hub-meta">
                    <span className="hub-name">{hub.name}</span>
                    <span className="hub-count tabular">
                      {count === 0 ? "Empty ring" : `${count} ${count === 1 ? "shortcut" : "shortcuts"}`}
                    </span>
                  </div>
                  <div className="hub-row-actions">
                    <label className="color-swatch" title={`Accent color for ${hub.name}`}>
                      <span className="sr-only">Accent color for {hub.name}</span>
                      <input
                        type="color"
                        value={hub.accent}
                        onChange={(event) => void setHubAccent(hub.id, event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn"
                      title="Change halo icon"
                      onClick={() => setIconHubId(hub.id)}
                    >
                      <ImageIcon size={13} />
                      Icon
                    </button>
                    <button
                      type="button"
                      className="btn"
                      title="Edit halo shortcuts"
                      onClick={() => void editHub(hub.id)}
                    >
                      <PencilIcon size={13} />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-icon btn-danger"
                      title={`Delete ${hub.name}`}
                      aria-label={`Delete ${hub.name}`}
                      onClick={() => void deleteHub(hub.id, hub.name)}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {cfg.hubs.length > 0 && !cfg.dockMode && (
          <div className="arrange-bar">
            <div className="arrange-heading">
              <span>Arrange selected</span>
              <button
                type="button"
                className="linkish"
                onClick={selectAllHubs}
                disabled={allSelected}
              >
                {allSelected ? "All selected" : "Select all"}
              </button>
            </div>
            <div className="arrange-actions">
              <button
                type="button"
                className="btn"
                disabled={!canDistribute}
                title="Space selected hubs evenly left to right"
                onClick={() => void arrangeSelected("distribute-horizontal")}
              >
                <DistributeHIcon size={13} />
                Spread H
              </button>
              <button
                type="button"
                className="btn"
                disabled={!canDistribute}
                title="Space selected hubs evenly top to bottom"
                onClick={() => void arrangeSelected("distribute-vertical")}
              >
                <DistributeVIcon size={13} />
                Spread V
              </button>
              <button
                type="button"
                className="btn"
                disabled={!canArrange}
                title="Align selected hubs to a shared horizontal middle"
                onClick={() => void arrangeSelected("middle")}
              >
                <AlignMiddleIcon size={13} />
                Middle
              </button>
              <button
                type="button"
                className="btn"
                disabled={!canArrange}
                title="Align selected hubs to a shared vertical center"
                onClick={() => void arrangeSelected("center")}
              >
                <AlignCenterIcon size={13} />
                Center
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card pref-list">
        <div className="pref-row">
          <div className="pref-info">
            <label htmlFor="dock-mode" className="pref-label">
              Unified desktop dock
            </label>
            <span className="pref-desc">Group all halos into one cohesive floating rail</span>
          </div>
          <input
            id="dock-mode"
            type="checkbox"
            className="toggle-switch"
            role="switch"
            checked={cfg.dockMode}
            onChange={(e) => void updateDockLayout(e.target.checked, cfg.dockOrientation)}
          />
        </div>

        {cfg.dockMode && (
          <div className="pref-row">
            <div className="pref-info">
              <span className="pref-label">Dock orientation</span>
              <span className="pref-desc">Choose horizontal bar or vertical rail</span>
            </div>
            <div className="segmented" role="group" aria-label="Dock orientation">
              <button
                type="button"
                className={cfg.dockOrientation === "horizontal" ? "active" : ""}
                onClick={() => void updateDockLayout(true, "horizontal")}
              >
                Horizontal
              </button>
              <button
                type="button"
                className={cfg.dockOrientation === "vertical" ? "active" : ""}
                onClick={() => void updateDockLayout(true, "vertical")}
              >
                Vertical
              </button>
            </div>
          </div>
        )}

        <div className="pref-row">
          <div className="pref-info">
            <span className="pref-label">Icon style</span>
            <span className="pref-desc">Choose Vibrant Fluent, Cyber Neon, or Bold Glyph</span>
          </div>
          <div className="segmented" role="group" aria-label="Icon style">
            {(
              [
                ["fluent", "Vibrant"],
                ["neon", "Cyber"],
                ["glyph", "Glyph"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={(cfg.iconTheme ?? "fluent") === value ? "active" : ""}
                onClick={() => void updateIconTheme(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="pref-row">
          <div className="pref-info">
            <label htmlFor="default-accent" className="pref-label">
              Default halo accent
            </label>
            <span className="pref-desc">Applied when creating new halos</span>
          </div>
          <div className="accent-control">
            <span className="hex-readout">{cfg.accent}</span>
            <label className="color-swatch" title="Default accent color">
              <input
                id="default-accent"
                type="color"
                value={cfg.accent}
                onChange={(e) => setCfg({ ...cfg, accent: e.target.value })}
              />
            </label>
          </div>
        </div>

        <div className="pref-row pref-slider-row">
          <div className="pref-slider-head">
            <div className="pref-info">
              <label htmlFor="dwell-range" className="pref-label">
                Folder hover delay
              </label>
              <span className="pref-desc">How long to hover before drilling into a folder</span>
            </div>
            <span className="pref-value-pill tabular">{cfg.dwellMs} ms</span>
          </div>
          <input
            id="dwell-range"
            type="range"
            className="orbit-range"
            min={80}
            max={600}
            step={10}
            value={cfg.dwellMs}
            aria-valuetext={`${cfg.dwellMs} milliseconds`}
            style={rangeStyle}
            onChange={(e) => setCfg({ ...cfg, dwellMs: Number(e.target.value) })}
          />
        </div>

        <div className="pref-row">
          <div className="pref-info">
            <label htmlFor="launch-signin" className="pref-label">
              Launch at sign-in
            </label>
            <span className="pref-desc">Start Halo automatically with Windows</span>
          </div>
          <input
            id="launch-signin"
            type="checkbox"
            className="toggle-switch"
            role="switch"
            checked={auto}
            onChange={async (e) => {
              const on = e.target.checked;
              if (on) await enable();
              else await disable();
              setAuto(await isEnabled());
            }}
          />
        </div>

        <div className="pref-row">
          <div className="pref-info">
            <label htmlFor="auto-update" className="pref-label">
              Install updates automatically
            </label>
            <span className="pref-desc">Keep Halo up to date in the background</span>
          </div>
          <input
            id="auto-update"
            type="checkbox"
            className="toggle-switch"
            role="switch"
            checked={cfg.autoUpdate}
            onChange={(e) => setCfg({ ...cfg, autoUpdate: e.target.checked })}
          />
        </div>
      </section>

      <section className="card update-card">
        <div className="update-info">
          <strong>Updates</strong>
          <span>{updateLabel()}</span>
        </div>
        <div className="update-actions">
          {pendingUpdate && (
            <button type="button" className="btn btn-primary" onClick={() => void installPendingUpdate()}>
              <DownloadIcon size={13} />
              Install
            </button>
          )}
          <button
            type="button"
            className="btn"
            disabled={updateStatus?.phase === "checking" || updateStatus?.phase === "downloading"}
            onClick={() => void checkForUpdates()}
          >
            <RefreshIcon size={13} />
            Check now
          </button>
        </div>
      </section>

      <div className="tips-card">
        Right-click any halo or click <strong>Edit</strong> to customize shortcuts, drop{" "}
        <code>.lnk</code>, <code>.exe</code>, or <code>.url</code> files onto wedges (max 12 per
        ring). Halo never moves files on your desktop.
      </div>

      <footer className="settings-footer">
        <span className={`status-text ${statusOk ? "ok" : ""}`}>
          {isDirty ? (
            <>
              <span className="dirty-dot" aria-hidden="true" />
              Unsaved preference changes
            </>
          ) : statusOk && status ? (
            <>
              <CheckIcon size={14} />
              {status}
            </>
          ) : (
            status
          )}
        </span>
        <button type="button" className="btn btn-primary" onClick={() => void save()}>
          Save changes
        </button>
      </footer>

      {iconHubId && (() => {
        const selectedHub = cfg.hubs.find((hub) => hub.id === iconHubId);
        if (!selectedHub) return null;
        return (
          <div className="icon-picker-backdrop" onClick={() => setIconHubId(null)}>
            <div
              className="icon-picker settings-icon-picker"
              style={{ ["--accent" as string]: selectedHub.accent }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="icon-picker-heading">
                <div>
                  <strong>{selectedHub.name} icon</strong>
                  <span>Choose a built-in icon or import your own image.</span>
                </div>
                <button
                  type="button"
                  className="btn btn-icon btn-ghost"
                  aria-label="Close icon picker"
                  onClick={() => setIconHubId(null)}
                >
                  <CloseIcon size={16} />
                </button>
              </div>
              <div className="icon-picker-actions">
                <button type="button" className="btn" onClick={() => void chooseBuiltinIcon(null)}>
                  Use letter
                </button>
                <button type="button" className="btn btn-primary" onClick={() => void chooseCustomIcon()}>
                  <ImageIcon size={14} />
                  Choose custom…
                </button>
                <div className="segmented" style={{ marginLeft: "auto" }} role="group" aria-label="Preview icon style">
                  {(
                    [
                      ["fluent", "Vibrant"],
                      ["neon", "Cyber"],
                      ["glyph", "Glyph"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={(cfg.iconTheme ?? "fluent") === value ? "active" : ""}
                      onClick={() => void updateIconTheme(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="icon-picker-scroll">
                {(["Desktop", "Games"] as const).map((category) => (
                  <section key={category}>
                    <h3>{category}</h3>
                    <div className="icon-picker-grid">
                      {BUILTIN_HUB_ICONS.filter((icon) => icon.category === category).map((icon) => (
                        <button
                          type="button"
                          key={icon.id}
                          className={selectedHub.icon === `builtin:${icon.id}` ? "selected" : ""}
                          title={icon.label}
                          aria-label={icon.label}
                          onClick={() => void chooseBuiltinIcon(icon.id)}
                        >
                          <HubIcon icon={`builtin:${icon.id}`} fallback="" />
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
