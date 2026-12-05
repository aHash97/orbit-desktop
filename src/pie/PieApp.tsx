import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Window } from "@tauri-apps/api/window";
import { confirm as confirmDialog, open } from "@tauri-apps/plugin-dialog";
import { api } from "../api";
import {
  type AppConfig,
  Hub,
  MenuItem,
  PieSession,
  folderNameAtPath,
  isFolder,
  itemsAtPath,
  mapAtPath,
  MAX_PER_RING,
} from "../types";
import {
  INNER_R,
  OUTER_R,
  computeSafeArc,
  fanBackdropPath,
  hitCenter,
  hitWedge,
  layoutWedges,
  maxRingOuterR,
  polar,
  wedgePath,
} from "./geometry";
import { Icon } from "../ui/Icon";
import { BUILTIN_HUB_ICONS, HubIcon } from "../ui/HubIcon";
import {
  ArrowLeftIcon,
  CheckIcon,
  CloseIcon,
  FolderOpenIcon,
  ImageIcon,
  PencilIcon,
  PlusIcon,
  SlidersIcon,
  TrashIcon,
} from "../ui/UiIcons";

type Ctx = { x: number; y: number; index: number | "center" | "empty" };
type CenterDrag = {
  pointerId: number;
  startX: number;
  startY: number;
  started: boolean;
};
type ItemDrag = {
  pointerId: number;
  id: string;
  startX: number;
  startY: number;
  started: boolean;
};

export function PieApp() {
  const [session, setSession] = useState<PieSession | null>(null);
  const [path, setPath] = useState<string[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [rename, setRename] = useState<{ target: "hub" | "item"; id?: string; value: string } | null>(
    null,
  );
  const [dragId, setDragId] = useState<string | null>(null);
  const [centerDragging, setCenterDragging] = useState(false);
  const [filesOver, setFilesOver] = useState(false);
  const [notice, setNotice] = useState("");
  const [iconPicker, setIconPicker] = useState(false);
  const dwellRef = useRef<number | null>(null);
  const leaveRef = useRef<number | null>(null);
  const sessionRef = useRef<PieSession | null>(null);
  const itemsRef = useRef<MenuItem[]>([]);
  const pathRef = useRef<string[]>([]);
  const centerDragRef = useRef<CenterDrag | null>(null);
  const itemDragRef = useRef<ItemDrag | null>(null);
  const suppressClickRef = useRef(false);
  const dialogOpenRef = useRef(false);

  useEffect(() => {
    let unlistenSession: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;

    const applySession = (payload: PieSession) => {
      setSession(payload);
      setPath([]);
      setHover(null);
      setCtx(null);
      setRename(null);
      setIconPicker(false);
      setNotice("");
      itemDragRef.current = null;
      setDragId(null);
    };

    void api.getPieSession().then((s) => {
      if (s) applySession(s);
    });

    listen<PieSession>("pie-session", (e) => applySession(e.payload)).then((fn) => {
      unlistenSession = fn;
    });

    let disposed = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const current = sessionRef.current;
        if (!current?.edit) return;
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setFilesOver(true);
        } else if (event.payload.type === "drop") {
          setFilesOver(false);
          void addPaths(event.payload.paths);
        } else {
          setFilesOver(false);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlistenDrop = fn;
      });

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setRename(null);
        setCtx(null);
        void api.closePie();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      disposed = true;
      unlistenSession?.();
      unlistenDrop?.();
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const hub: Hub | null = session?.hub ?? null;
  const edit = session?.edit ?? false;
  const items = hub ? itemsAtPath(hub.items, path) : [];
  const plus = edit && items.length < MAX_PER_RING;
  const visualCount = Math.max(items.length + (plus ? 1 : 0), items.length === 0 && edit ? 1 : 0);
  const safeArc = useMemo(
    () =>
      session
        ? computeSafeArc(
            session.centerX,
            session.centerY,
            session.width,
            session.height,
            OUTER_R + 18,
            8,
            session.dockSide,
          )
        : null,
    [session],
  );
  const wedges = useMemo(
    () => layoutWedges(visualCount || 1, safeArc ?? undefined),
    [visualCount, safeArc],
  );

  sessionRef.current = session;
  itemsRef.current = items;
  pathRef.current = path;

  function clearDwell() {
    if (dwellRef.current) {
      window.clearTimeout(dwellRef.current);
      dwellRef.current = null;
    }
  }

  function clearLeave() {
    if (leaveRef.current) {
      window.clearTimeout(leaveRef.current);
      leaveRef.current = null;
    }
  }

  async function addPaths(paths: string[], targetIndex: number | null = null) {
    const current = sessionRef.current;
    if (!current) return;
    const hubNow = current.hub;
    const liveItems = itemsRef.current;
    const metas: MenuItem[] = [];
    for (const p of paths) {
      try {
        metas.push(await api.shortcutMeta(p));
      } catch {
        /* skip */
      }
    }
    if (metas.length === 0) {
      setNotice("No supported shortcuts were selected.");
      return;
    }

    const next = [...liveItems];
    const room = MAX_PER_RING - next.length;
    const add = metas.slice(0, Math.max(0, room));
    if (add.length === 0) {
      setNotice("This ring is full. Remove an icon before adding another.");
      return;
    }

    if (targetIndex != null && targetIndex < next.length) {
      next.splice(targetIndex, 0, ...add);
      if (next.length > MAX_PER_RING) next.length = MAX_PER_RING;
    } else {
      next.push(...add);
    }
    const tree = mapAtPath(hubNow.items, pathRef.current, () => next);
    await api.setHubItems(hubNow.id, tree);
    setSession((s) => (s ? { ...s, hub: { ...s.hub, items: tree } } : s));
    setCtx(null);
    setNotice(`${add.length} shortcut${add.length === 1 ? "" : "s"} added.`);
  }

  async function pickShortcuts() {
    clearLeave();
    setCtx(null);
    setNotice("");
    dialogOpenRef.current = true;
    try {
      const selected = await open({
        multiple: true,
        directory: false,
        title: "Add shortcuts to Halo",
        filters: [
          {
            name: "Shortcuts and applications",
            extensions: ["lnk", "exe", "url"],
          },
        ],
      });
      if (!selected) return;
      await addPaths(Array.isArray(selected) ? selected : [selected]);
    } catch (error) {
      setNotice(`Could not open file picker: ${String(error)}`);
    } finally {
      dialogOpenRef.current = false;
    }
  }

  async function persist(nextItems: MenuItem[]) {
    if (!hub) return;
    const next = mapAtPath(hub.items, path, () => nextItems);
    await api.setHubItems(hub.id, next);
    setSession((s) => (s ? { ...s, hub: { ...s.hub, items: next } } : s));
  }

  function drill(index: number) {
    const item = items[index];
    if (!item || !isFolder(item)) return;
    clearDwell();
    setPath((p) => [...p, item.id]);
    setHover(null);
    setCtx(null);
  }

  async function activate(index: number) {
    const item = items[index];
    if (!item) {
      if (edit) await pickShortcuts();
      return;
    }
    if (isFolder(item)) {
      drill(index);
      return;
    }
    if (!hub) return;
    if (edit) return;
    const hubId = hub.id;
    await api.closePie();
    try {
      await api.launch(item.path);
    } catch (error) {
      setNotice(`Could not launch ${item.name}: ${String(error)}`);
      await api.openPie(hubId, false);
    }
  }

  function onMove(ev: React.PointerEvent) {
    if (!session) return;
    const centerDrag = centerDragRef.current;
    if (centerDrag?.pointerId === ev.pointerId) {
      const distance = Math.hypot(ev.clientX - centerDrag.startX, ev.clientY - centerDrag.startY);
      if (!centerDrag.started && distance >= 5) {
        centerDrag.started = true;
        suppressClickRef.current = true;
        setCenterDragging(true);
        clearDwell();
        clearLeave();
        setHover(null);
        void (async () => {
          const orb = await Window.getByLabel(`orb-${session.hub.id}`);
          if (!orb) return;
          await orb.startDragging();
          await api.finishOrbDrag(session.hub.id);
          await api.closePie();
        })().finally(() => {
          centerDragRef.current = null;
          setCenterDragging(false);
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 250);
        });
      }
      if (centerDrag.started) {
        ev.preventDefault();
        return;
      }
    }
    const itemDrag = itemDragRef.current;
    if (itemDrag?.pointerId === ev.pointerId) {
      const distance = Math.hypot(ev.clientX - itemDrag.startX, ev.clientY - itemDrag.startY);
      if (!itemDrag.started && distance >= 5) {
        itemDrag.started = true;
        setDragId(itemDrag.id);
        clearDwell();
        clearLeave();
        setCtx(null);
      }
      if (itemDrag.started) ev.preventDefault();
    }
    clearLeave();
    const x = ev.clientX;
    const y = ev.clientY;
    if (hitCenter(x, y, session.centerX, session.centerY)) {
      clearDwell();
      setHover(null);
      return;
    }
    const idx = hitWedge(x, y, session.centerX, session.centerY, wedges);
    if (idx !== hover) {
      clearDwell();
      setHover(idx);
      const item = idx != null ? items[idx] : undefined;
      if (!edit && idx != null && item && isFolder(item)) {
        dwellRef.current = window.setTimeout(() => drill(idx), session.dwellMs);
      }
    }
    const dist = Math.hypot(x - session.centerX, y - session.centerY);
    const outerLimit = maxRingOuterR(wedges) + 36;
    if (!edit && dist > outerLimit) {
      leaveRef.current = window.setTimeout(() => {
        void api.closePie();
      }, 180);
    }
  }

  async function onClick(ev: React.MouseEvent) {
    if (!session || ev.button !== 0) return;
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setCtx(null);
    const x = ev.clientX;
    const y = ev.clientY;
    if (hitCenter(x, y, session.centerX, session.centerY)) {
      if (path.length > 0) {
        setPath((p) => p.slice(0, -1));
        return;
      }
      if (edit) {
        setRename({ target: "hub", value: hub?.name ?? "" });
        return;
      }
      await api.closePie();
      return;
    }
    const idx = hitWedge(x, y, session.centerX, session.centerY, wedges);
    if (idx == null) {
      if (!edit) await api.closePie();
      return;
    }
    await activate(idx);
  }

  function onContext(ev: React.MouseEvent) {
    ev.preventDefault();
    if (!session) return;
    clearDwell();
    clearLeave();
    const x = ev.clientX;
    const y = ev.clientY;
    if (hitCenter(x, y, session.centerX, session.centerY)) {
      setCtx({ x, y, index: "center" });
      return;
    }
    const idx = hitWedge(x, y, session.centerX, session.centerY, wedges);
    if (idx == null) {
      setCtx({ x, y, index: "empty" });
      return;
    }
    setCtx({ x, y, index: idx });
  }

  async function removeAt(index: number) {
    const next = items.filter((_, i) => i !== index);
    await persist(next);
    setCtx(null);
  }

  async function applyRename() {
    if (!rename || !hub) return;
    const value = rename.value.trim() || (rename.target === "hub" ? "Hub" : "Item");
    if (rename.target === "hub") {
      await api.renameHub(hub.id, value);
      setSession((s) => (s ? { ...s, hub: { ...s.hub, name: value } } : s));
    } else {
      const next = items.map((it) =>
        it.id === rename.id ? { ...it, name: value } : it,
      );
      await persist(next);
    }
    setRename(null);
  }

  async function deleteCurrentHub() {
    if (!hub) return;
    const confirmed = await confirmDialog(`Delete “${hub.name}” and all of its shortcuts?`, {
      title: "Delete halo",
      kind: "warning",
      okLabel: "Delete",
      cancelLabel: "Cancel",
    });
    if (!confirmed) return;
    await api.deleteHub(hub.id);
    await api.closePie();
  }

  function applyUpdatedConfig(config: AppConfig) {
    const updated = config.hubs.find((candidate) => candidate.id === hub?.id);
    if (updated) {
      setSession((current) => current ? { ...current, hub: updated, accent: updated.accent } : current);
    }
  }

  async function chooseAccent(accent: string) {
    if (!hub) return;
    try {
      applyUpdatedConfig(await api.setHubAccent(hub.id, accent));
      setNotice("Halo color updated.");
    } catch (error) {
      setNotice(`Could not update color: ${String(error)}`);
    }
  }

  async function chooseBuiltinIcon(id: string | null) {
    if (!hub) return;
    try {
      applyUpdatedConfig(await api.setHubIcon(hub.id, id ? `builtin:${id}` : null));
      setIconPicker(false);
      setNotice(id ? "Halo icon updated." : "Halo icon removed.");
    } catch (error) {
      setNotice(`Could not update icon: ${String(error)}`);
    }
  }

  async function chooseCustomIcon() {
    if (!hub) return;
    dialogOpenRef.current = true;
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Choose a halo icon",
        filters: [{ name: "Images", extensions: ["svg", "ico", "jpg", "jpeg", "png"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      applyUpdatedConfig(await api.importHubIcon(hub.id, selected));
      setIconPicker(false);
      setNotice("Custom halo icon saved.");
    } catch (error) {
      setNotice(`Could not use that icon: ${String(error)}`);
    } finally {
      dialogOpenRef.current = false;
    }
  }

  async function onInternalDrop(movingId: string, toIndex: number) {
    const from = items.findIndex((it) => it.id === movingId);
    setDragId(null);
    suppressClickRef.current = true;
    if (from < 0 || from === toIndex) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(Math.min(Math.max(0, toIndex), next.length), 0, moved);
    await persist(next);
  }

  if (!session || !hub) {
    return <div className="pie-root idle" />;
  }

  const cx = session.centerX;
  const cy = session.centerY;
  const title = folderNameAtPath(hub, path);
  const emptyEdit = edit && items.length === 0;
  const isFull = !safeArc || safeArc.isFull;
  const maxR = emptyEdit ? OUTER_R : maxRingOuterR(wedges);
  const [emptyX, emptyY] = isFull
    ? [cx, cy + 76]
    : polar(cx, cy, 108, safeArc.start + safeArc.span / 2);
  const controlsX = Math.min(Math.max(cx, 120), Math.max(120, session.width - 120));
  const controlsTop =
    cy > session.height - 235
      ? Math.max(12, cy - maxR - 54)
      : Math.min(session.height - 46, cy + maxR + 26);

  const isMultiRing = wedges.some((w) => w.ring > 0);
  const effectiveCount = safeArc && !safeArc.isFull
    ? Math.round(visualCount * ((Math.PI * 2) / safeArc.span))
    : items.length;

  return (
    <div
      data-icon-theme={session.iconTheme ?? "fluent"}
      className={`pie-root ${edit ? "edit" : ""} ${centerDragging ? "center-dragging" : ""} ${
        dragId ? "item-dragging" : ""
      } ${isMultiRing ? "multi-ring" : ""} ${
        effectiveCount <= 4 ? "sparse" : effectiveCount <= 8 ? "medium" : "dense"
      }`}
      style={{
        ["--accent" as string]: session.accent,
        transformOrigin: `${cx}px ${cy}px`,
      }}
      onPointerDown={(ev) => {
        if (
          ev.button === 0 &&
          hitCenter(ev.clientX, ev.clientY, session.centerX, session.centerY)
        ) {
          centerDragRef.current = {
            pointerId: ev.pointerId,
            startX: ev.clientX,
            startY: ev.clientY,
            started: false,
          };
        }
      }}
      onPointerMove={onMove}
      onPointerUp={(ev) => {
        if (centerDragRef.current?.pointerId === ev.pointerId && !centerDragRef.current.started) {
          centerDragRef.current = null;
        }
        const itemDrag = itemDragRef.current;
        if (itemDrag?.pointerId === ev.pointerId) {
          itemDragRef.current = null;
          if (!itemDrag.started) {
            setDragId(null);
            return;
          }
          const dropIndex = hitWedge(
            ev.clientX,
            ev.clientY,
            session.centerX,
            session.centerY,
            wedges,
          );
          if (dropIndex != null && dropIndex <= items.length) {
            void onInternalDrop(itemDrag.id, dropIndex);
          } else {
            setDragId(null);
          }
        }
      }}
      onPointerCancel={(ev) => {
        if (centerDragRef.current?.pointerId === ev.pointerId) {
          centerDragRef.current = null;
          setCenterDragging(false);
        }
        itemDragRef.current = null;
        setDragId(null);
      }}
      onPointerLeave={() => {
        if (!edit && !dialogOpenRef.current) {
          leaveRef.current = window.setTimeout(() => void api.closePie(), 220);
        }
      }}
      onClick={onClick}
      onContextMenu={onContext}
    >
      <svg className="pie-svg" width="100%" height="100%">
        <defs>
          <radialGradient id="pie-glass-grad" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stopColor="rgba(28, 36, 48, 0.88)" />
            <stop offset="100%" stopColor="rgba(10, 14, 21, 0.86)" />
          </radialGradient>
          <radialGradient id="pie-center-grad" cx="50%" cy="35%" r="70%">
            <stop offset="0%" stopColor="rgba(26, 34, 46, 0.96)" />
            <stop offset="100%" stopColor="rgba(9, 13, 19, 0.96)" />
          </radialGradient>
          <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#000000" floodOpacity="0.55" />
          </filter>
        </defs>
        {isFull ? (
          <>
            <circle
              className="glass-disc"
              cx={cx}
              cy={cy}
              r={OUTER_R + 18}
              filter="url(#soft)"
            />
            <circle
              className="glass-rim"
              cx={cx}
              cy={cy}
              r={OUTER_R + 16.5}
            />
          </>
        ) : (
          <path
            className="glass-disc"
            d={fanBackdropPath(cx, cy, maxR + 18, safeArc)}
            filter="url(#soft)"
          />
        )}
        {emptyEdit ? (
          isFull ? (
            <circle
              className="empty-ring"
              cx={cx}
              cy={cy}
              r={(INNER_R + OUTER_R) / 2}
            />
          ) : (
            <path
              className="empty-ring"
              d={wedgePath(cx, cy, INNER_R + 8, OUTER_R - 8, safeArc.start, safeArc.start + safeArc.span)}
            />
          )
        ) : (
          wedges.map((w, i) => {
            const item = items[i];
            const isPlus = plus && i === items.length;
            const active = hover === i;
            return (
              <path
                key={item?.id ?? `plus-${i}`}
                className={`wedge ${active ? "hot" : ""} ${isPlus ? "plus" : ""} ${
                  item && isFolder(item) ? "folder" : ""
                }`}
                d={wedgePath(cx, cy, w.r0, w.r1, w.a0, w.a1)}
                onPointerDown={(ev) => {
                  if (item && ev.button === 0) {
                    itemDragRef.current = {
                      pointerId: ev.pointerId,
                      id: item.id,
                      startX: ev.clientX,
                      startY: ev.clientY,
                      started: false,
                    };
                  }
                }}
              />
            );
          })
        )}
        <circle className="center-disc" cx={cx} cy={cy} r={INNER_R - 2} />
      </svg>

      <div className="center-label" style={{ left: cx, top: cy }}>
        {!path.length && hub.icon && (
          <HubIcon
            icon={hub.icon}
            fallback={hub.name.trim().slice(0, 1).toUpperCase() || "O"}
            className="center-hub-icon"
          />
        )}
        <div className="center-kicker">
          {path.length ? (
            <>
              <ArrowLeftIcon size={10} />
              Back
            </>
          ) : edit ? (
            "Edit"
          ) : (
            "Halo"
          )}
        </div>
        <div className="center-title">{title}</div>
        {edit && (
          <button
            type="button"
            className="center-done"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void api.closePie();
            }}
          >
            Done
          </button>
        )}
      </div>

      {emptyEdit && (
        <div
          className="empty-actions"
          style={{ left: emptyX, top: emptyY, transform: "translate(-50%, -50%)" }}
        >
          <button
            type="button"
            className="empty-add"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void pickShortcuts();
            }}
          >
            <PlusIcon size={15} />
            Add shortcuts
          </button>
        </div>
      )}

      {notice && <div className="pie-notice">{notice}</div>}
      {edit && !path.length && (
        <div
          className="edit-hub-controls"
          style={{ left: controlsX, top: controlsTop, bottom: "auto" }}
        >
          <label title="Hub accent color">
            <span>Color</span>
            <span className="color-swatch">
              <input
                type="color"
                value={hub.accent}
                onChange={(event) => void chooseAccent(event.target.value)}
              />
            </span>
          </label>
          <button type="button" onClick={() => setIconPicker(true)}>
            <ImageIcon size={12} />
            Halo icon…
          </button>
        </div>
      )}
      {filesOver && (
        <div className="drop-overlay" style={{ left: cx, top: cy }}>
          Drop to add
        </div>
      )}

      {!emptyEdit &&
        wedges.map((w, i) => {
          const item = items[i];
          const isPlus = plus && i === items.length;
          const [lx, ly] = polar(cx, cy, w.iconR, w.mid);
          return (
            <div
              key={item?.id ?? `plus-label-${i}`}
              className={`wedge-ui ${Math.sin(w.mid) > 0.15 ? "lower" : "upper"} ${
                hover === i ? "hot" : ""
              }`}
              style={{ left: lx, top: ly }}
            >
              {item ? (
                <>
                  <Icon item={item} />
                  <span className="wedge-name">{item.name}</span>
                </>
              ) : isPlus ? (
                <>
                  <span className="plus-mark">
                    <PlusIcon size={20} />
                  </span>
                  <span className="wedge-name">Add files</span>
                </>
              ) : null}
            </div>
          );
        })}

      {ctx && (
        <ul
          className="ctx"
          style={{
            left: Math.min(ctx.x, Math.max(12, session.width - 196)),
            top: Math.min(ctx.y, Math.max(12, session.height - 230)),
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {ctx.index === "center" && (
            <>
              <li onClick={() => setRename({ target: "hub", value: hub.name })}>
                <PencilIcon size={13} /> Rename halo
              </li>
              <li onClick={() => { setCtx(null); setIconPicker(true); }}>
                <ImageIcon size={13} /> Change halo icon…
              </li>
              <li onClick={() => void pickShortcuts()}>
                <PlusIcon size={13} /> Add icon…
              </li>
              {!edit && (
                <li onClick={() => void api.openPie(hub.id, true)}>
                  <SlidersIcon size={13} /> Edit halo
                </li>
              )}
              <li className="ctx-sep" aria-hidden="true" />
              <li className="danger" onClick={() => void deleteCurrentHub()}>
                <TrashIcon size={13} /> Delete halo
              </li>
              <li onClick={() => void api.closePie()}>
                <CheckIcon size={13} /> Done
              </li>
            </>
          )}
          {ctx.index === "empty" && (
            <>
              <li onClick={() => void pickShortcuts()}>
                <PlusIcon size={13} /> Add icon…
              </li>
              {!edit && (
                <li onClick={() => void api.openPie(hub.id, true)}>
                  <SlidersIcon size={13} /> Edit halo
                </li>
              )}
              <li onClick={() => void api.closePie()}>
                <CheckIcon size={13} /> Done
              </li>
            </>
          )}
          {typeof ctx.index === "number" && items[ctx.index] && (
            <>
              <li
                onClick={() =>
                  setRename({
                    target: "item",
                    id: items[ctx.index as number].id,
                    value: items[ctx.index as number].name,
                  })
                }
              >
                <PencilIcon size={13} /> Rename icon
              </li>
              {isFolder(items[ctx.index]) && (
                <li onClick={() => drill(ctx.index as number)}>
                  <FolderOpenIcon size={13} /> Open folder
                </li>
              )}
              <li onClick={() => void pickShortcuts()}>
                <PlusIcon size={13} /> Add icon…
              </li>
              {!edit && (
                <li onClick={() => void api.openPie(hub.id, true)}>
                  <SlidersIcon size={13} /> Edit halo
                </li>
              )}
              <li className="ctx-sep" aria-hidden="true" />
              <li className="danger" onClick={() => void removeAt(ctx.index as number)}>
                <TrashIcon size={13} /> Delete icon
              </li>
            </>
          )}
          {typeof ctx.index === "number" && !items[ctx.index] && (
            <>
              <li onClick={() => void pickShortcuts()}>
                <PlusIcon size={13} /> Add icon…
              </li>
              {!edit && (
                <li onClick={() => void api.openPie(hub.id, true)}>
                  <SlidersIcon size={13} /> Edit halo
                </li>
              )}
            </>
          )}
        </ul>
      )}

      {rename && (
        <form
          className="rename"
          style={{ left: cx, top: cy }}
          onPointerDown={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            void applyRename();
          }}
        >
          <input
            autoFocus
            value={rename.value}
            onChange={(e) => setRename({ ...rename, value: e.target.value })}
            onBlur={() => void applyRename()}
            maxLength={32}
          />
        </form>
      )}

      {iconPicker && (
        <div
          className="icon-picker"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="icon-picker-heading">
            <div>
              <strong>Halo icon</strong>
              <span>Choose a built-in icon or import your own image.</span>
            </div>
            <button
              type="button"
              className="btn btn-icon btn-ghost"
              aria-label="Close icon picker"
              onClick={() => setIconPicker(false)}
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
                      className={hub.icon === `builtin:${icon.id}` ? "selected" : ""}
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
      )}
    </div>
  );
}
