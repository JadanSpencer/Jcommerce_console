// electron/main.js
// Desktop shell for JCommerce Console. Serves the CRA build over app:// so the
// absolute paths CRA emits (/static/..., /service-worker.js) resolve correctly.
const { app, BrowserWindow, Menu, protocol, net, shell, ipcMain, dialog, screen, Notification, clipboard } = require('electron');
const os = require('os');
const fs = require('fs/promises');
const path = require('path');
const fsSync = require('fs');
const { pathToFileURL } = require('url');
const { IS_WIN, fixPath } = require('./platform');
fixPath(); // Windows: git, node and firebase on PATH when started from the Start menu
const venture = require('./venture');
const live = require('./live');
const backup = require('./backup');
const finder = require('./finder');
finder.register();

const SCHEME = 'app';
const BUILD_DIR = path.join(__dirname, '..', 'build');
const DEV_URL = process.env.ELECTRON_START_URL; // e.g. http://localhost:3000

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, allowServiceWorkers: true } },
]);

let win;

// Last window size and position, kept between launches
const BOUNDS_FILE = () => path.join(app.getPath('userData'), 'window.json');
function loadBounds() {
  try {
    const saved = JSON.parse(fsSync.readFileSync(BOUNDS_FILE(), 'utf8'));
    const b = saved.bounds;
    const onScreen = screen.getAllDisplays().some(d => b.x < d.bounds.x + d.bounds.width - 80 && b.x + b.width > d.bounds.x + 80 && b.y >= d.bounds.y && b.y < d.bounds.y + d.bounds.height - 80);
    return onScreen && b.width >= 380 && b.height >= 560 ? saved : null;
  } catch { return null; }
}

function createWindow() {
  // A normal, resizable window. It reopens at the size and place you left it;
  // the first time it fills the screen (not macOS fullscreen: green button or ⌃⌘F for that).
  const saved = loadBounds();
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    ...(saved?.bounds || {}),
    minWidth: 380,
    minHeight: 560,
    backgroundColor: '#0c0506',
    title: 'JCommerce Console',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  win.once('ready-to-show', () => { if (!saved || saved.maximized) win.maximize(); win.show(); });
  win.on('close', () => {
    try { fsSync.writeFileSync(BOUNDS_FILE(), JSON.stringify({ bounds: win.getNormalBounds(), maximized: win.isMaximized() })); } catch {}
  });

  // External links (target="_blank", wa.me, client websites) open in the default browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // tel:, mailto:, and any off-app navigation are handed to macOS
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${SCHEME}://`) && !(DEV_URL && url.startsWith(DEV_URL))) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });

  win.loadURL(DEV_URL || `${SCHEME}://console/`);
}

// Render the invoice HTML off-screen, print it to PDF, and save where the user picks
ipcMain.handle('invoice:save-pdf', async (_e, { html, filename }) => {
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    // Web fonts finish after the load event; give them a moment so the PDF isn't set in fallbacks
    await new Promise(r => setTimeout(r, 700));
    const pdf = await pdfWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'Letter',
      margins: { marginType: 'none' },
    });
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('downloads'), path.basename(filename)),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { ok: false };
    await fs.writeFile(filePath, pdf);
    shell.openPath(filePath);
    return { ok: true, filePath };
  } finally {
    pdfWin.destroy();
  }
});

// Save a full copy of the console's data to a file the owner chooses
ipcMain.handle('data:export', async (_e, { json, filename }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), path.basename(filename)),
    filters: [/\.txt$/i.test(filename) ? { name: 'Text', extensions: ['txt'] } : { name: 'Backup', extensions: ['json'] }],
  });
  if (canceled || !filePath) return { ok: false };
  await fs.writeFile(filePath, json, 'utf8');
  return { ok: true, filePath };
});

// A Mac notification for something that needs the owner now (Runner control room)
ipcMain.handle('app:notify', (_e, { title, body } = {}) => {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title: String(title || '').slice(0, 80), body: String(body || '').slice(0, 300), silent: false });
  n.on('click', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send('app:open', 'orders'); } });
  n.show();
  return true;
});

// The Dock icon's number: Runner orders waiting on the owner (src/OrderWatch.js)
ipcMain.handle('app:badge', (_e, n) => { try { app.setBadgeCount(Math.max(0, Math.min(99, Number(n) || 0))); } catch {} return true; });

// Outreach videos: the ad made for each niche goes with the first WhatsApp message.
// WhatsApp links can't carry a file, so the chat opens with the message typed and
// the video is put on the clipboard: Enter sends the message, ⌘V then Enter the video.
const AD_DIR = path.join(os.homedir(), 'Documents', 'Jcommerce', 'runner-ads', 'ready-to-post');
const videoFile = name => (/^[a-z0-9-]+\.mp4$/.test(String(name || '')) ? path.join(AD_DIR, name) : null);
const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
ipcMain.handle('outreach:videos', () => {
  try { return fsSync.readdirSync(AD_DIR).filter(f => /\.mp4$/.test(f) && !/-sfx-only\.mp4$/.test(f)); } catch { return []; }
});
// Put a file on the clipboard the way Finder's ⌘C does (AppleScript), or failing that as a file list
const copyFile = file => new Promise(resolve => {
  // Windows: the same as Explorer's Ctrl+C on the file, so Ctrl+V pastes it into WhatsApp
  if (IS_WIN) {
    const ps = `Set-Clipboard -LiteralPath '${file.replace(/'/g, "''")}'`;
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, err => resolve(!err));
    return;
  }
  require('child_process').execFile('osascript', ['-e', `set the clipboard to (POSIX file ${JSON.stringify(file)})`], err => {
    if (!err) return resolve(true);
    try {
      clipboard.clear();
      clipboard.writeBuffer('NSFilenamesPboardType', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><array><string>${xml(file)}</string></array></plist>`));
      resolve(true);
    } catch { resolve(false); }
  });
});
ipcMain.handle('outreach:send', async (_e, { phone, text, video } = {}) => {
  const d = String(phone || '').replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(d)) return { ok: false, error: 'No usable phone number' };
  let copied = false;
  const file = videoFile(video);
  if (file && fsSync.existsSync(file)) copied = await copyFile(file);
  // Windows: WhatsApp Desktop registers the whatsapp:// link type when installed
  const appInstalled = IS_WIN ? !!app.getApplicationNameForProtocol('whatsapp://') : fsSync.existsSync('/Applications/WhatsApp.app');
  const msg = encodeURIComponent(String(text || '').slice(0, 3000));
  shell.openExternal(appInstalled ? `whatsapp://send?phone=${d}&text=${msg}` : `https://wa.me/${d}?text=${msg}`);
  return { ok: true, copied, app: appInstalled };
});
ipcMain.handle('outreach:reveal', (_e, name) => {
  const file = videoFile(name);
  if (!file || !fsSync.existsSync(file)) return false;
  shell.showItemInFolder(file);
  return true;
});

// Read-only access to another project folder (Ventures section)
venture.register(() => win);
// Live cost figures (read-only; keys stay encrypted on this Mac)
live.register(venture.cliToken);
backup.register(() => win);

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    IS_WIN ? { role: 'fileMenu' } : { role: 'appMenu' }, // the app menu exists only on the Mac
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ]));
}

app.whenReady().then(() => {
  protocol.handle(SCHEME, (req) => {
    const { pathname } = new URL(req.url);
    let filePath = path.normalize(path.join(BUILD_DIR, decodeURIComponent(pathname)));
    // Block path traversal; fall back to index.html for SPA routes
    if (!filePath.startsWith(BUILD_DIR) || !path.extname(filePath)) {
      filePath = path.join(BUILD_DIR, 'index.html');
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });

  buildMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
