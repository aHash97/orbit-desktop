import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import { api } from "../api";
import { MAX_PER_RING, type AppConfig, type Hub, type MenuItem } from "../types";
import { HubIcon } from "../ui/HubIcon";

const DOCK_MARGIN = 48;
const DOCK_INSET = 8;
const DOCK_GRIP = 20;
const DOCK_SLOT_MAIN = 70;
const DOCK_GAP = 6;

function hubIndexAtPosition(cfg: AppConfig, lx: number, ly: number): number | null {
  if (cfg.hubs.length === 0) return null;
  const main = cfg.dockOrientation === "vertical" ? ly : lx;
  const start = DOCK_MARGIN + DOCK_INSET + DOCK_GRIP + DOCK_GAP;
  const rel = main - start;
  if (rel < 0) return 0;
  const step = DOCK_SLOT_MAIN + DOCK_GAP;
  const idx = Math.floor(rel / step);
  return Math.min(Math.max(idx, 0), cfg.hubs.length - 1);
}

export function DockApp({ initialActiveHubId = null }: { initialActiveHubId?: string | null }) {
  const dockWindow = getCurrentWindow();
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [dropHubId, setDropHubId] = useState<string | null>(null);
  const [activeHubId, setActiveHubId] = useState<string | null>(initialActiveHubId);
  const cfgRef = useRef<AppConfig | null>(null);
  const hoverTimer = useRef<number | null>(null);
  const dragging = useRef(false);
  const savePositionTimer = useRef<number | null>(null);

  useEffect(() => {
    const apply = (next: AppConfig) => {
      cfgRef.current = next;
      setCfg(next);
    };
    void api.getConfig().then(apply);
    let unCfg: (() => void) | undefined;
    let unPie: (() => void) | undefined;
    void listen<AppConfig>("config-updated", (e) => apply(e.payload)).then((fn) => {
      unCfg = fn;
    });
    void listen<string | null>("pie-state", (e) => setActiveHubId(e.payload)).then((fn) => {
      unPie = fn;
    });
    return () => {
      unCfg?.();
      unPie?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const current = cfgRef.current;
        if (!current || current.hubs.length === 0) return;
        if (event.payload.type === "leave") {
          setDropHubId(null);
          return;
        }
        const scale = window.devicePixelRatio || 1;
        const pos = "position" in event.payload ? event.payload.position : null;
        const idx = pos ? hubIndexAtPosition(current, pos.x / scale, pos.y / scale) : 0;
        const targetHub: Hub | undefined = idx != null ? current.hubs[idx] : current.hubs[0];
        if (!targetHub) return;

        if (event.payload.type === "enter" || event.payload.type === "over") {
          setDropHubId(targetHub.id);
          return;
        }
        if (event.payload.type !== "drop") return;
        setDropHubId(null);
        const paths = event.payload.paths;
        void (async () => {
          const room = MAX_PER_RING - targetHub.items.length;
          if (room <= 0) {
            await api.openPie(targetHub.id, true);
            return;
          }
          const added: MenuItem[] = [];
          for (const path of paths.slice(0, room)) {
            try {
              added.push(await api.shortcutMeta(path));
            } catch {
              // Keep valid shortcuts if a mixed selection contains an unsupported shell item.
            }
          }
          if (added.length === 0) return;
          const next = await api.setHubItems(targetHub.id, [...targetHub.items, ...added]);
          cfgRef.current = next;
          setCfg(next);
          await api.openPie(targetHub.id, true);
        })();
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    let unlistenMoved: (() => void) | undefined;
    void dockWindow
      .onMoved(() => {
        dragging.current = true;
        if (savePositionTimer.current) window.clearTimeout(savePositionTimer.current);
        savePositionTimer.current = window.setTimeout(() => {
          savePositionTimer.current = null;
          void api.finishDockDrag().finally(() => {
            dragging.current = false;
          });
        }, 180);
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenMoved = fn;
      });
    return () => {
      disposed = true;
      unlistenMoved?.();
      if (savePositionTimer.current) window.clearTimeout(savePositionTimer.current);
    };
  }, []);

  function cancelHover() {
    if (hoverTimer.current) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  }

  if (!cfg || cfg.hubs.length === 0) {
    return <div className="dock-root" />;
  }

  const vertical = cfg.dockOrientation === "vertical";
  const activeIdx = activeHubId ? cfg.hubs.findIndex((h) => h.id === activeHubId) : -1;
  const expanded = activeIdx >= 0;

  return (
    <div className="dock-root" data-icon-theme={cfg.iconTheme ?? "fluent"}>
      <div className={`dock-pill ${vertical ? "vertical" : "horizontal"} ${expanded ? "expanded" : ""}`}>
        <div className="dock-bg" aria-hidden="true" />
        <div
          className={`dock-grip ${expanded ? "shift-prev" : ""}`}
          title="Drag to move dock"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            cancelHover();
            dragging.current = true;
            void dockWindow.startDragging().finally(() => {
              if (!savePositionTimer.current) dragging.current = false;
            });
          }}
        >
          <span />
          <span />
          <span />
        </div>

        <div className="dock-slots">
          {cfg.hubs.map((hub, i) => {
            const letter = hub.name.trim().slice(0, 1).toUpperCase() || "O";
            const isDrop = dropHubId === hub.id;
            const shiftClass =
              activeIdx < 0
                ? ""
                : i < activeIdx
                  ? "shift-prev"
                  : i > activeIdx
                    ? "shift-next"
                    : "is-active";
            return (
              <div
                key={hub.id}
                className={`dock-slot ${isDrop ? "files-over" : ""} ${shiftClass}`}
                style={{ ["--accent" as string]: hub.accent }}
                onPointerEnter={() => {
                  if (dragging.current) return;
                  cancelHover();
                  hoverTimer.current = window.setTimeout(() => {
                    void api.openPie(hub.id, false);
                  }, 160);
                }}
                onPointerLeave={cancelHover}
                onContextMenu={(e) => {
                  e.preventDefault();
                  cancelHover();
                  void api.openPie(hub.id, true);
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  cancelHover();
                }}
              >
                <div className="dock-orb">
                  <HubIcon icon={hub.icon} fallback={letter} className="dock-hub-icon" />
                </div>
                <span className="dock-label">{hub.name}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
