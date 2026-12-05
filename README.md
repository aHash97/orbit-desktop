# Halo

Desktop halos for Windows. Hover a halo in the unified glass dock (or free-floating mode) to open an adaptive radial pie menu and launch shortcuts with a click.

Halo is **not** a Kando clone. It does not hook Explorer, it does not move your files, and it does not try to be a global marking menu. It plants a few glass orbs on the desktop and stays out of the way of normal windows and games.

## How it works

- Halo creates the first halo for you and opens a small control center on first launch.
- Launch Halo again, double-click its tray icon, or choose **Open Halo** in the tray to reopen the control center.
- **New halo** adds another halo to your dock (or desktop) and opens its editor.
- **Hover** a halo to open the pie. **Right-click anywhere in the halo** to add,
  rename, or delete an icon, or to enter the full halo editor.
- **Hold and drag** the dock grip (or an individual orb in free-floating mode) to move it anywhere on the desktop; Orbit remembers the position.
- **Unified desktop dock**: By default, hubs group into one smoked-glass floating rail with hub names and a horizontal/vertical toggle in Settings. Turn **Unified desktop dock** off in Settings if you prefer independent free-floating orbs.
- **Click an icon** to launch it. Halo closes the pie before handing the shortcut to Windows; if Windows rejects the launch, the pie reopens with an error. Press and move an icon at least a few pixels to reorder it without entering edit mode.
- A ring holds **at most 12 items**.
- Edit mode: click **Add files** to choose `.lnk` / `.exe` / `.url` files, or drop them onto the ring. Halo resolves Windows `.lnk` files to their real target when importing them, so deleting the desktop shortcut does not remove the app from a hub. The editor also exposes that hub's accent color and hub icon.
- The control center gives every hub its own color, icon picker (with **Vibrant**, **Cyber**, and **Glyph** icon styles), **Edit**, and **Delete** controls. The default accent is used only when creating new hubs.
- **Arrange** in the control center can distribute selected hubs horizontally or vertically, align them to a shared **Middle**, or align them to a shared **Center**. A single hub snaps to the middle or center of its monitor. The settings window is resizable and keeps a stable size across high-DPI monitors.

Halo never scans or relocates the shortcuts already on your desktop. You pick what goes in a hub.

Halo checks the signed GitHub release feed automatically by default. You can disable automatic updates or run a manual check from **Halo Settings → Updates**.

## Requirements

- Windows 10 or 11 (x64)
- [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (already on most Windows 11 machines)
- For development: Node.js 22+, Rust (MSVC), Visual Studio Build Tools with the C++ workload

## Install

Download the Windows `.exe` installer from the [latest GitHub release](https://github.com/aHash97/orbit-desktop/releases/latest).

Once the initial WinGet package is accepted into the community repository, Orbit can also be installed and upgraded from a terminal:

```powershell
winget install --id aHash97.Orbit --exact
```

## Develop

```bash
npm install
npm run tauri icon
npm run tauri dev
```

To prune stale artifacts or wipe the Rust build cache:

```bash
npm run sweep        # Keeps only artifacts needed for current builds (via cargo-sweep)
npm run clean:tauri  # Full wipe of src-tauri/target
```

First run: Halo opens its control center and creates **Halo 1**. Use **Edit** to add shortcuts. If the window is closed, launch Orbit again or double-click its tray icon.

Config lives at `%APPDATA%\Halo\config.json`. Tray → **Open config folder** if you want to edit it by hand.

## Build an installer

```bash
npm run tauri build
```

The NSIS installer lands in `src-tauri/target/release/bundle/nsis/`. It is unsigned in v1, so SmartScreen will complain until you sign it.

Pushing an annotated version tag such as `v0.1.0` builds the installer and publishes it with a SHA-256 checksum on GitHub Releases. The annotated tag message becomes the approved release notes.

## Why not a real desktop icon?

Windows Explorer does not expose hover on `.lnk` files without injecting into Explorer. That breaks on updates and looks like malware. Halo uses a small non-activating transparent window that normal application windows cover.

## License

MIT
