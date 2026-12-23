// electron/preload.js
// The small, explicit API the React app can use when running as the Mac app.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  exportData: (json, filename) => ipcRenderer.invoke('data:export', { json, filename }),
  // A Mac notification (with its sound) for something that needs the owner now
  notify: (title, body) => ipcRenderer.invoke('app:notify', { title, body }),
  // A clicked order alert opens that section (src/App.js)
  onOpen: cb => { const h = (_e, id) => cb(id); ipcRenderer.on('app:open', h); return () => ipcRenderer.removeListener('app:open', h); },
  // The number on the Dock icon: orders waiting on the owner (0 clears it)
  badge: n => ipcRenderer.invoke('app:badge', n),
  // Encrypted backups: the password goes in once and never comes back out
  backup: {
    status: () => ipcRenderer.invoke('backup:status'),
    setPassword: (value, current) => ipcRenderer.invoke('backup:setPassword', { value, current }),
    make: (payload, auto, label) => ipcRenderer.invoke('backup:make', { payload, auto, label }),
    verify: file => ipcRenderer.invoke('backup:verify', file),
    saveCopy: file => ipcRenderer.invoke('backup:saveCopy', file),
    reveal: file => ipcRenderer.invoke('backup:reveal', file),
    email: file => ipcRenderer.invoke('backup:email', file),
  },
  // Lead Finder: read a business's own website for the call notes (electron/finder.js)
  finder: { inspect: url => ipcRenderer.invoke('finder:inspect', url) },
  saveInvoicePdf: (html, filename) => ipcRenderer.invoke('invoice:save-pdf', { html, filename }),
  // Outreach: open the WhatsApp chat with the message, with the niche's ad video on the clipboard
  outreach: {
    videos: () => ipcRenderer.invoke('outreach:videos'),
    send: (phone, text, video) => ipcRenderer.invoke('outreach:send', { phone, text, video }),
    reveal: name => ipcRenderer.invoke('outreach:reveal', name),
  },
  // Live cost figures. Keys go in, but never come back out to the window.
  live: {
    status: () => ipcRenderer.invoke('live:status'),
    setKey: (id, value) => ipcRenderer.invoke('live:setKey', { id, value }),
    fetch: (source, project) => ipcRenderer.invoke('live:fetch', { source, project }),
  },
  // Ventures: look into another project folder (read-only)
  venture: {
    overview: dir => ipcRenderer.invoke('venture:overview', dir),
    money: (project, days) => ipcRenderer.invoke('venture:money', { project, days }),
    billing: project => ipcRenderer.invoke('venture:billing', project),
    ops: (project, dir) => ipcRenderer.invoke('venture:ops', { project, dir }),
    ownerAction: (project, body) => ipcRenderer.invoke('venture:ownerAction', { project, body }),
    findOrder: (project, query) => ipcRenderer.invoke('venture:findOrder', { project, query }),
    desk: project => ipcRenderer.invoke('venture:desk', { project }),
    recentOrders: (project, hours) => ipcRenderer.invoke('venture:recentOrders', { project, hours }),
    runnerFinance: (project, days) => ipcRenderer.invoke('venture:runnerFinance', { project, days }),
    receiptImage: (project, orderId) => ipcRenderer.invoke('venture:receiptImage', { project, orderId }),
    findUser: (project, text) => ipcRenderer.invoke('venture:findUser', { project, text }),
    signups: (project, opts) => ipcRenderer.invoke('venture:signups', { project, opts }),
    orderPing: project => ipcRenderer.invoke('venture:orderPing', { project }),
    pick: () => ipcRenderer.invoke('venture:pick'),
    open: dir => ipcRenderer.invoke('venture:open', dir),
    doc: (dir, file) => ipcRenderer.invoke('venture:doc', { dir, file }),
    run: (dir, id) => ipcRenderer.invoke('venture:run', { dir, id }),
    stop: () => ipcRenderer.invoke('venture:stop'),
    onOutput: cb => { const h = (_e, payload) => cb(payload); ipcRenderer.on('venture:output', h); return () => ipcRenderer.removeListener('venture:output', h); },
  },
});
