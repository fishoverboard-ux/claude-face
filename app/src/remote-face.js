// Lets Claude change its face and state without anyone rebuilding the app.
//
// Face page: fetched from faceUrl now and then, cached in the app's data folder,
//   and used instead of the bundled src/face.html. If it can't be fetched (offline,
//   repo missing) the last cached copy is used, and failing that the bundled one.
// State: state.json from stateUrl (polled) and/or a local state.json in the app's
//   data folder (checked every 2 s, handy for hooks). Whichever has the newer set_at wins.

const { app, net } = require('electron');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const MARKER = '<!-- claude-face v1 -->';

function loadRemoteConfig(overrides = {}) {
  let base = {};
  try {
    base = JSON.parse(fs.readFileSync(path.join(__dirname, 'remote.json'), 'utf8'));
  } catch {}
  return { ...base, ...overrides };
}

async function fetchText(url) {
  const bust = (url.includes('?') ? '&' : '?') + 't=' + Date.now();
  const res = await net.fetch(url + bust, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

class RemoteFace extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.dir = app.getPath('userData');
    this.cachePath = path.join(this.dir, 'face-cache.html');
    this.localStatePath = path.join(this.dir, 'state.json');
    this.bundledPath = path.join(__dirname, 'face.html');
    this.faceSource = 'bundled';
    this.lastFaceCheck = null;
    this.lastState = null;
    this.localMtime = 0;
    this.remoteState = null;
    this.localState = null;
  }

  // Which file the window should load right now.
  facePath() {
    if (fs.existsSync(this.cachePath)) {
      this.faceSource = this.faceSource === 'bundled' ? 'cached' : this.faceSource;
      return this.cachePath;
    }
    this.faceSource = 'bundled';
    return this.bundledPath;
  }

  start() {
    this.checkFace();
    this.pollState();
    this.faceTimer = setInterval(() => this.checkFace(), (this.cfg.facePollMinutes || 30) * 60 * 1000);
    this.stateTimer = setInterval(() => this.pollState(), (this.cfg.statePollSeconds || 45) * 1000);
    this.localTimer = setInterval(() => this.checkLocalState(), 2000);
  }

  stop() {
    clearInterval(this.faceTimer);
    clearInterval(this.stateTimer);
    clearInterval(this.localTimer);
  }

  async checkFace() {
    if (!this.cfg.faceUrl) return;
    try {
      const html = await fetchText(this.cfg.faceUrl);
      this.lastFaceCheck = new Date();
      if (!html.includes(MARKER)) throw new Error('not a face page');
      const old = fs.existsSync(this.cachePath) ? fs.readFileSync(this.cachePath, 'utf8') : null;
      this.faceSource = 'repo';
      if (old !== html) {
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(this.cachePath, html);
        this.emit('face-updated', this.cachePath);
      }
    } catch (e) {
      this.faceError = String(e.message || e);
    }
    this.emit('status');
  }

  async pollState() {
    if (!this.cfg.stateUrl) return;
    try {
      this.remoteState = JSON.parse(await fetchText(this.cfg.stateUrl));
    } catch {}
    this.publish();
  }

  checkLocalState() {
    try {
      const st = fs.statSync(this.localStatePath);
      if (st.mtimeMs === this.localMtime) return;
      this.localMtime = st.mtimeMs;
      this.localState = JSON.parse(fs.readFileSync(this.localStatePath, 'utf8'));
      // a local file without set_at counts as "now"
      if (this.localState && !this.localState.set_at) this.localState.set_at = new Date(st.mtimeMs).toISOString();
      this.publish();
    } catch {}
  }

  publish() {
    const pick = [this.remoteState, this.localState]
      .filter((s) => s && typeof s.state === 'string')
      .sort((a, b) => (Date.parse(b.set_at) || 0) - (Date.parse(a.set_at) || 0))[0];
    if (!pick) return;
    this.lastState = pick;
    this.emit('state', pick);
  }

  resetToBundled() {
    try {
      fs.unlinkSync(this.cachePath);
    } catch {}
    this.faceSource = 'bundled';
    this.emit('face-updated', this.bundledPath);
  }
}

module.exports = { RemoteFace, loadRemoteConfig };
