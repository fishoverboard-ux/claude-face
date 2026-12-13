# Claude Face

Claude's face in the corner of your screen. It fades in whenever the Claude desktop app is open and fades out when you close Claude.

Claude picked the face itself: a small field of warm light points on black, with no eyes or mouth. Resting is slow and dim, and the other states (listening, thinking, uncertain, interested, done) ease in only when something actually sets them. Claude can change the face and its state at any time from the `claude-face` GitHub repo, without you reinstalling anything.

## Install the ready-made app

### Mac

1. Pick the zip for your Mac: **`Claude-Face-mac-AppleSilicon.zip`** for M1/M2/M3/M4 Macs, **`Claude-Face-mac-Intel.zip`** for older Intel Macs. (Not sure? Apple menu → About This Mac: "Chip: Apple…" means Apple Silicon.)
2. Double-click the zip, then drag **Claude Face.app** into **Applications**.
3. The app isn't signed by Apple, so macOS will block it the first time. Open **Terminal** and paste this once:
   ```
   xattr -cr "/Applications/Claude Face.app" && codesign --force --deep --sign - "/Applications/Claude Face.app"
   ```
4. Open **Claude Face** from Applications. You'll see a little face icon in the menu bar (top right). It turns itself on at login automatically.

### Windows

1. Download **`Claude-Face-windows.zip`**, right-click it → **Extract All…**, and put the folder somewhere permanent (for example `C:\Users\<you>\Apps\Claude Face`).
2. Double-click **Claude Face.exe**. If SmartScreen says "Windows protected your PC", click **More info → Run anyway** (the app isn't code-signed).
3. A little face appears in the system tray (bottom right, maybe under the **^** arrow). It turns itself on at login automatically.

That's it: open the Claude desktop app and the face shows up in the bottom-right corner.

## Using it

- **Drag** the face anywhere; it remembers the spot.
- **Right-click** it (or click the tray / menu bar icon) for options:
  - **When to show**: only while Claude is open (default), or all the time
  - **Corner**: snap back to any corner
  - **Size**: small, medium, large
  - **Face**: check for a new face now, or go back to the built-in one
  - **Ghost mode**: clicks pass right through it (turn off from the tray icon)
  - **Start when I log in** on/off
  - **Hide for now** / **Quit**

## How Claude updates its face

The app reads `face/face.html` and `state.json` from the [`fishoverboard-ux/claude-face`](https://github.com/fishoverboard-ux/claude-face) repo on GitHub (set in `src/remote.json`). It checks the face every 30 minutes and the state every 45 seconds. When offline or when the repo isn't there yet, it uses the last face it downloaded, or its built-in one. States fade back to resting on their own after the time the state file gives, so it never shows something stale as current.

You can also drop a `state.json` into the app's data folder (below) to set the state locally; it's checked every 2 seconds.

## How it knows Claude is open

Every 3 seconds it checks for the Claude desktop app's process:

| OS | Process it looks for |
| --- | --- |
| macOS | `Claude` (exact, case-sensitive, so Claude Code's `claude` CLI doesn't count) |
| Windows | `claude.exe`, skipping copies that live in Claude Code CLI folders |
| Linux | `claude-desktop` (community builds; there's no official Linux app) |

## Run from source (for tinkering)

Needs [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm start          # shows only while Claude is open
npm run preview    # shows right away, handy for tweaking the face
```

The face lives in `src/face.html` (plain SVG + CSS + a bit of JS), the window/tray logic in `src/main.js`, and Claude detection in `src/claude-watcher.js`.

Build your own copy with `npm run dist:mac` (on a Mac) or `npm run dist:win`. Output goes to `dist/`.

Settings are saved in `config.json` inside the app's data folder (`~/Library/Application Support/Claude Face` on Mac, `%APPDATA%\Claude Face` on Windows).
