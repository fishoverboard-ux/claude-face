const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { ClaudeWatcher } = require('./claude-watcher');
const { RemoteFace, loadRemoteConfig } = require('./remote-face');

// ---------- single instance ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// ---------- settings ----------
const SIZES = { Small: 110, Medium: 150, Large: 200 };
const CORNERS = ['bottom-right', 'bottom-left', 'top-right', 'top-left'];
const DEFAULTS = {
  mode: 'with-claude', // 'with-claude' | 'always'
  corner: 'bottom-right',
  size: 'Medium',
  customPos: null, // {x, y} after the user drags it
  ghost: false, // click-through
  remote: {}, // overrides for src/remote.json (faceUrl, stateUrl)
};
const configPath = () => path.join(app.getPath('userData'), 'config.json');
let config = { ...DEFAULTS };
function loadConfig() {
  try {
    config = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configPath(), 'utf8')) };
  } catch {
    config = { ...DEFAULTS };
  }
  if (process.argv.includes('--always')) config.mode = 'always';
}
function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
  } catch {}
}

// ---------- state ----------
let win = null;
let tray = null;
let watcher = null;
let claudeOpen = false;
let userHidden = false; // "Hide for now" from the menu
let remote = null;
let hideTimer = null;

const MARGIN = 18;

function sizePx() {
  return SIZES[config.size] || SIZES.Medium;
}

function cornerPosition() {
  const s = sizePx();
  const { workArea: wa } = screen.getPrimaryDisplay();
  const right = wa.x + wa.width - s - MARGIN;
  const bottom = wa.y + wa.height - s - MARGIN;
  const left = wa.x + MARGIN;
  const top = wa.y + MARGIN;
  switch (config.corner) {
    case 'bottom-left':
      return { x: left, y: bottom };
    case 'top-right':
      return { x: right, y: top };
    case 'top-left':
      return { x: left, y: top };
    default:
      return { x: right, y: bottom };
  }
}

function targetPosition() {
  const s = sizePx();
  if (config.customPos) {
    // make sure the saved spot is still on some screen
    const d = screen.getDisplayMatching({ ...config.customPos, width: s, height: s });
    const wa = d.workArea;
    const x = Math.min(Math.max(config.customPos.x, wa.x), wa.x + wa.width - s);
    const y = Math.min(Math.max(config.customPos.y, wa.y), wa.y + wa.height - s);
    return { x, y };
  }
  return cornerPosition();
}

function placeWindow() {
  if (!win) return;
  const s = sizePx();
  const { x, y } = targetPosition();
  win.setBounds({ x: Math.round(x), y: Math.round(y), width: s, height: s });
}

function createWindow() {
  const s = sizePx();
  const { x, y } = targetPosition();
  win = new BrowserWindow({
    x: Math.round(x),
    y: Math.round(y),
    width: s,
    height: s,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    title: 'Claude Face',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  applyGhost();
  win.loadFile(remote.facePath());
  win.webContents.on('did-finish-load', () => {
    if (win.isVisible()) win.webContents.send('face:appear');
    if (remote.lastState) win.webContents.send('face:state', remote.lastState);
  });
  win.on('closed', () => (win = null));
}

function applyGhost() {
  if (!win) return;
  win.setIgnoreMouseEvents(!!config.ghost, { forward: true });
}

// ---------- show / hide ----------
function shouldShow() {
  if (userHidden) return false;
  return config.mode === 'always' || claudeOpen;
}

function updateVisibility() {
  if (!win) return;
  if (process.env.CLAUDE_FACE_DEBUG) console.log(`[face] claudeOpen=${claudeOpen} mode=${config.mode} show=${shouldShow()}`);
  if (shouldShow()) {
    clearTimeout(hideTimer);
    if (!win.isVisible()) {
      placeWindow();
      win.showInactive();
      win.webContents.send('face:appear');
    }
  } else if (win.isVisible()) {
    win.webContents.send('face:disappear');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => win && win.hide(), 950);
  }
  refreshMenu();
}

// ---------- dragging (done by hand so clicks still work) ----------
let dragStart = null;
ipcMain.on('drag:start', (_e, pt) => {
  if (!win) return;
  const b = win.getBounds();
  dragStart = { mx: pt.x, my: pt.y, wx: b.x, wy: b.y };
});
ipcMain.on('drag:move', (_e, pt) => {
  if (!win || !dragStart) return;
  const s = sizePx();
  win.setBounds({
    x: Math.round(dragStart.wx + pt.x - dragStart.mx),
    y: Math.round(dragStart.wy + pt.y - dragStart.my),
    width: s,
    height: s,
  });
});
ipcMain.on('drag:end', () => {
  if (!win || !dragStart) return;
  const b = win.getBounds();
  if (Math.abs(b.x - dragStart.wx) + Math.abs(b.y - dragStart.wy) > 3) {
    config.customPos = { x: b.x, y: b.y };
    saveConfig();
  }
  dragStart = null;
});
ipcMain.on('menu:popup', () => {
  if (win) buildMenu().popup({ window: win });
});

// ---------- tray / menu ----------
function trayIcon() {
  const file = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
  const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', file));
  if (process.platform === 'darwin') img.setTemplateImage(true);
  return img;
}

function buildMenu() {
  const visible = win && win.isVisible();
  const status =
    config.mode === 'always'
      ? 'Showing all the time'
      : claudeOpen
        ? 'Claude is open, so I’m here'
        : 'Waiting for Claude to open…';
  const items = [
    { label: status, enabled: false },
    { type: 'separator' },
    visible
      ? { label: 'Hide for now', click: () => ((userHidden = true), updateVisibility()) }
      : {
          label: 'Show now',
          click: () => {
            userHidden = false;
            if (!shouldShow()) config.mode = 'always';
            saveConfig();
            updateVisibility();
          },
        },
    {
      label: 'When to show',
      submenu: [
        {
          label: 'Only while Claude is open',
          type: 'radio',
          checked: config.mode === 'with-claude',
          click: () => ((config.mode = 'with-claude'), (userHidden = false), saveConfig(), updateVisibility()),
        },
        {
          label: 'All the time',
          type: 'radio',
          checked: config.mode === 'always',
          click: () => ((config.mode = 'always'), (userHidden = false), saveConfig(), updateVisibility()),
        },
      ],
    },
    {
      label: 'Corner',
      submenu: CORNERS.map((c) => ({
        label: c.replace('-', ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
        type: 'radio',
        checked: !config.customPos && config.corner === c,
        click: () => ((config.corner = c), (config.customPos = null), saveConfig(), placeWindow()),
      })),
    },
    {
      label: 'Size',
      submenu: Object.keys(SIZES).map((k) => ({
        label: k,
        type: 'radio',
        checked: config.size === k,
        click: () => ((config.size = k), saveConfig(), placeWindow()),
      })),
    },
    {
      label: 'Face',
      submenu: [
        { label: faceStatus(), enabled: false },
        { label: 'Check for a new face now', click: () => remote.checkFace() },
        { label: 'Go back to the built-in face', click: () => remote.resetToBundled() },
      ],
    },
    {
      label: 'Ghost mode (clicks pass through)',
      type: 'checkbox',
      checked: config.ghost,
      click: (i) => ((config.ghost = i.checked), saveConfig(), applyGhost()),
    },
  ];
  if (app.isPackaged && process.platform !== 'linux') {
    items.push({
      label: 'Start when I log in',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, openAsHidden: true }),
    });
  }
  items.push({ type: 'separator' }, { label: 'Quit Claude Face', click: () => app.quit() });
  return Menu.buildFromTemplate(items);
}

function faceStatus() {
  const src = { repo: 'Using the latest face from the repo', cached: 'Using the last face downloaded', bundled: 'Using the built-in face' }[remote.faceSource];
  return src || 'Using the built-in face';
}

function refreshMenu() {
  if (!tray) return;
  tray.setContextMenu(buildMenu());
}

// ---------- boot ----------
app.whenReady().then(() => {
  loadConfig();
  if (process.platform === 'darwin' && app.dock) app.dock.hide();

  // First run of the installed app: turn on launch-at-login so it "just works".
  if (app.isPackaged && process.platform !== 'linux' && !config.loginItemSet) {
    app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
    config.loginItemSet = true;
    saveConfig();
  }

  remote = new RemoteFace(loadRemoteConfig(config.remote));
  remote.on('state', (st) => win && win.webContents.send('face:state', st));
  remote.on('face-updated', (file) => win && win.loadFile(file));
  remote.on('status', refreshMenu);

  createWindow();

  tray = new Tray(trayIcon());
  tray.setToolTip('Claude Face');
  refreshMenu();
  if (process.platform === 'win32') tray.on('click', () => tray.popUpContextMenu());

  win.webContents.once('did-finish-load', () => {
    watcher = new ClaudeWatcher();
    watcher.on('change', (open) => {
      claudeOpen = open;
      if (open) userHidden = false;
      updateVisibility();
    });
    watcher.start();
    remote.start();
    updateVisibility();
  });

  screen.on('display-metrics-changed', placeWindow);
  screen.on('display-removed', placeWindow);
});

app.on('second-instance', () => {
  userHidden = false;
  if (!shouldShow()) config.mode = 'always';
  updateVisibility();
});

// Keep running in the tray even with no windows visible.
app.on('window-all-closed', (e) => e.preventDefault());
app.on('before-quit', () => {
  if (watcher) watcher.stop();
  if (remote) remote.stop();
});
