// electron/platform.js
// The few things the console does differently on Windows and on the Mac.
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

const IS_WIN = process.platform === 'win32';

// Where command-line tools live when the app is started from the Start menu,
// which doesn't always get the PATH a terminal has. On Windows that includes
// the portable Node and Firebase CLI in %LOCALAPPDATA%\runner-tools\node.
function winPath() {
  const extra = [
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'runner-tools', 'node'),
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'npm'),
    'C:\\Program Files\\nodejs',
    'C:\\Program Files\\Git\\cmd',
    'C:\\Program Files\\GitHub CLI',
  ].filter(p => fs.existsSync(p));
  return [...extra, process.env.PATH || process.env.Path || ''].join(';');
}

/**
 * Runs a shell command line: the login shell on the Mac (so npm/firebase are
 * on PATH when launched from Finder), cmd.exe on Windows.
 */
function runShell(cmd, opts = {}) {
  if (IS_WIN) {
    const env = { ...(opts.env || process.env) };
    delete env.Path; // Windows has both spellings; keep one
    env.PATH = winPath();
    return spawn(cmd, { ...opts, env, shell: true, windowsHide: true });
  }
  return spawn('/bin/zsh', ['-lc', cmd], opts);
}

/** Discards a command's output: "> /dev/null" on the Mac, "> NUL" on Windows. */
const quiet = cmd => `${cmd} ${IS_WIN ? '>NUL 2>&1' : '>/dev/null 2>&1'}`;

/** Windows: put git, node and firebase on this app's PATH, for every command it runs. */
function fixPath() {
  if (!IS_WIN) return;
  const p = winPath();
  delete process.env.Path;
  process.env.PATH = p;
}

module.exports = { IS_WIN, runShell, quiet, fixPath };
