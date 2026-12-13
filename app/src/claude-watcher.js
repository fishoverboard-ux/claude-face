// Watches for the Claude desktop app and reports when it opens or closes.
//
// Process names we look for:
//   macOS   -> "Claude"       (the main process of /Applications/Claude.app)
//   Windows -> "claude.exe"   (installed under %LOCALAPPDATA%\AnthropicClaude or WindowsApps)
//   Linux   -> no official Claude desktop app; we look for "claude-desktop" (community builds)
//
// Claude Code (the CLI) is also called "claude", so we take care not to mistake it
// for the desktop app: on macOS the match is exact and case-sensitive ("Claude" only),
// and on Windows we skip any claude.exe that lives in a CLI install folder.

const { execFile } = require('child_process');
const { EventEmitter } = require('events');

const CLI_PATH_HINTS = ['\\.local\\bin\\', '\\node_modules\\', '\\npm\\', '\\.claude\\'];

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 8000 }, (err, stdout) => {
      resolve({ ok: !err, code: err ? err.code : 0, stdout: stdout || '' });
    });
  });
}

class ClaudeWatcher extends EventEmitter {
  constructor({ intervalMs = 3000, extraNames = [] } = {}) {
    super();
    this.intervalMs = intervalMs;
    this.extraNames = extraNames;
    this.running = null; // unknown until first check
    this.timer = null;
    this.winPathCache = new Map(); // pid -> isDesktopApp
  }

  start() {
    const tick = async () => {
      let now = false;
      try {
        now = await this.isClaudeRunning();
      } catch (e) {
        now = false;
      }
      if (now !== this.running) {
        this.running = now;
        this.emit('change', now);
      }
      this.timer = setTimeout(tick, this.intervalMs);
    };
    tick();
  }

  stop() {
    clearTimeout(this.timer);
  }

  async isClaudeRunning() {
    switch (process.platform) {
      case 'darwin':
        return this.checkMac();
      case 'win32':
        return this.checkWindows();
      default:
        return this.checkLinux();
    }
  }

  async checkMac() {
    for (const name of ['Claude', ...this.extraNames]) {
      const r = await run('/usr/bin/pgrep', ['-x', name]);
      if (r.ok && r.stdout.trim()) return true;
    }
    return false;
  }

  async checkLinux() {
    for (const name of ['claude-desktop', ...this.extraNames]) {
      const r = await run('pgrep', ['-x', name]);
      if (r.ok && r.stdout.trim()) return true;
    }
    return false;
  }

  async checkWindows() {
    const names = ['claude.exe', ...this.extraNames];
    const pids = [];
    for (const name of names) {
      const r = await run('tasklist', ['/FI', `IMAGENAME eq ${name}`, '/FO', 'CSV', '/NH']);
      for (const line of r.stdout.split(/\r?\n/)) {
        const m = line.match(/^"([^"]+)","(\d+)"/);
        if (m && m[1].toLowerCase() === name.toLowerCase()) pids.push(m[2]);
      }
    }
    if (pids.length === 0) {
      this.winPathCache.clear();
      return false;
    }
    // tasklist is cheap; PowerShell is not, so we only ask for a process's path
    // the first time we see its PID and remember the answer.
    const unknown = pids.filter((p) => !this.winPathCache.has(p));
    if (unknown.length) {
      const ps = `Get-CimInstance Win32_Process -Filter "${unknown
        .map((p) => `ProcessId=${p}`)
        .join(' OR ')}" | ForEach-Object { "$($_.ProcessId)|$($_.ExecutablePath)" }`;
      const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
      const seen = new Set();
      for (const line of r.stdout.split(/\r?\n/)) {
        const [pid, ...rest] = line.trim().split('|');
        if (!pid) continue;
        const p = rest.join('|').toLowerCase();
        seen.add(pid);
        // Unknown path (access denied) counts as the desktop app.
        const isCli = p && CLI_PATH_HINTS.some((h) => p.includes(h));
        this.winPathCache.set(pid, !isCli);
      }
      for (const pid of unknown) if (!seen.has(pid)) this.winPathCache.set(pid, true);
    }
    // forget PIDs that are gone
    for (const pid of [...this.winPathCache.keys()]) if (!pids.includes(pid)) this.winPathCache.delete(pid);
    return pids.some((p) => this.winPathCache.get(p));
  }
}

module.exports = { ClaudeWatcher };
