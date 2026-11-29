// dhara desktop: an Electron shell around the dashboard that adds on-device compression and
// parallel uploads. The renderer never sees R2 credentials, only presigned URLs from the API.

const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, net, protocol, safeStorage, session, shell } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { probe, transcode, detectEncoder } = require("./transcode");
const { uploadAll } = require("./upload");

const config = loadConfig();
const SCHEME = "app";
const ORIGIN = `${SCHEME}://dhara`;
const RENDERER = path.join(__dirname, "..", "renderer");
const ASSETS = path.join(__dirname, "..", "assets");
const jobs = new Map(); // jobId -> { ac, workDir, name, total, sent, phase, progress, uploaded }

let mainWindow = null;
let tray = null;
let quitting = false;
let finishedWhileHidden = 0; // uploads that completed while the window was in the tray

// One running copy: a second launch just brings the existing window back.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
}

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function loadConfig() {
  // Packaged builds bake config.json (from DHARA_API_BASE / DHARA_PLAYER_ORIGIN at build time).
  // In development the environment wins.
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "config.json"), "utf8"));
  } catch {
    /* defaults */
  }
  const dev = !app.isPackaged;
  const devUrl = dev ? process.env.DHARA_DEV_URL || "" : "";
  return {
    // Against the Vite dev server the API is same-origin (proxied), so the base stays empty.
    apiBase: devUrl ? "" : (dev && process.env.DHARA_API_BASE) || file.apiBase || "http://localhost:8000",
    playerOrigin: (dev && process.env.DHARA_PLAYER_ORIGIN) || file.playerOrigin || "http://localhost:8000",
    devUrl,
  };
}

// ---------------- secure token storage ----------------

const tokenFile = () => path.join(app.getPath("userData"), "session.bin");

function getRefresh() {
  try {
    const buf = fs.readFileSync(tokenFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : null;
  } catch {
    return null;
  }
}

function setRefresh(token) {
  if (!token) return fs.rmSync(tokenFile(), { force: true });
  if (!safeStorage.isEncryptionAvailable()) return; // never write a refresh token in plain text
  fs.writeFileSync(tokenFile(), safeStorage.encryptString(token), { mode: 0o600 });
}

// ---------------- window ----------------

function createWindow({ show = true } = {}) {
  const win = new BrowserWindow({
    show,
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: "dhara",
    backgroundColor: "#f7f7f4",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: [`--dhara-api=${config.apiBase}`, `--dhara-version=${app.getVersion()}`],
      // Compression and uploads are driven from the renderer; keep it at full speed while hidden in the tray.
      backgroundThrottling: false,
    },
  });
  // Closing the window keeps dhara running in the tray (menu bar on macOS); only Quit exits.
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    hintTrayOnce();
  });
  win.on("show", () => {
    finishedWhileHidden = 0;
    refreshTray();
  });
  // Links (docs, embed previews in a new tab) open in the real browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(ORIGIN) && !(config.devUrl && url.startsWith(config.devUrl))) e.preventDefault();
  });
  if (process.env.DHARA_SMOKE === "1" && !app.isPackaged) require("../scripts/smoke")(win, app);
  win.loadURL(config.devUrl || `${ORIGIN}/app`);
  mainWindow = win;
  return win;
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// ---------------- tray ----------------

const statePath = () => path.join(app.getPath("userData"), "state.json");

function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8"));
  } catch {
    return {};
  }
}

function writeState(patch) {
  try {
    fs.writeFileSync(statePath(), JSON.stringify({ ...readState(), ...patch }));
  } catch {
    /* best effort */
  }
}

function hintTrayOnce() {
  if (readState().trayHintShown) return;
  writeState({ trayHintShown: true });
  const body =
    process.platform === "darwin"
      ? "dhara keeps running in the menu bar. Uploads continue in the background."
      : "dhara keeps running in the system tray. Uploads continue in the background. Right-click the icon to quit.";
  if (Notification.isSupported()) new Notification({ title: "dhara is still running", body, silent: true }).show();
}

function trayImage() {
  if (process.platform === "darwin") {
    const img = nativeImage.createFromPath(path.join(ASSETS, "trayTemplate.png"));
    img.setTemplateImage(true);
    return img;
  }
  return nativeImage.createFromPath(path.join(ASSETS, "tray.png"));
}

// Overall progress of one job: compression is roughly 60% of the work, upload the rest.
const jobProgress = (j) => (j.phase === "uploading" ? 0.6 + 0.4 * j.progress : 0.6 * j.progress);

function statusLine() {
  const active = [...jobs.values()];
  if (!active.length) return finishedWhileHidden ? `${finishedWhileHidden} upload${finishedWhileHidden > 1 ? "s" : ""} finished` : "No uploads running";
  const pct = Math.round((100 * active.reduce((a, j) => a + jobProgress(j), 0)) / active.length);
  const compressing = active.filter((j) => j.phase !== "uploading").length;
  const uploading = active.length - compressing;
  const parts = [compressing && `compressing ${compressing}`, uploading && `uploading ${uploading}`].filter(Boolean).join(", ");
  return `${parts[0].toUpperCase()}${parts.slice(1)} · ${pct}%`;
}

let lastMenuKey = "";
let lastTipAt = 0;

function refreshTray({ force = false } = {}) {
  const active = [...jobs.values()];
  const status = statusLine();

  // Taskbar / dock progress.
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setProgressBar(active.length ? active.reduce((a, j) => a + jobProgress(j), 0) / active.length : -1);
  }
  if (!tray) return;

  const now = Date.now();
  if (force || now - lastTipAt > 1000) {
    lastTipAt = now;
    tray.setToolTip(`dhara — ${status}`);
  }

  // Rebuilding the menu on every progress tick makes it flicker while open; only when the summary changes.
  const menuKey = `${active.length}:${active.filter((j) => j.phase === "uploading").length}:${finishedWhileHidden}:${Math.floor(
    (active.reduce((a, j) => a + jobProgress(j), 0) / (active.length || 1)) * 20,
  )}`;
  if (!force && menuKey === lastMenuKey) return;
  lastMenuKey = menuKey;

  const login = app.getLoginItemSettings();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open dhara", click: showWindow },
      { type: "separator" },
      { label: status, enabled: false },
      ...active.map((j) => ({
        label: `   ${j.name} — ${j.phase === "uploading" ? "uploading" : "compressing"} ${Math.round(j.progress * 100)}%`,
        enabled: false,
      })),
      { type: "separator" },
      {
        label: process.platform === "darwin" ? "Open at login" : "Start with Windows",
        type: "checkbox",
        checked: login.openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked, openAsHidden: true, args: ["--hidden"] });
          refreshTray({ force: true });
        },
      },
      { type: "separator" },
      { label: "Quit dhara", click: () => app.quit() },
    ]),
  );
}

function createTray() {
  tray = new Tray(trayImage());
  // Windows: a left click opens the window; the menu is on right click. macOS shows the menu on click.
  if (process.platform !== "darwin") tray.on("click", showWindow);
  refreshTray({ force: true });
}

function startedHidden() {
  return process.argv.includes("--hidden") || (process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAsHidden);
}

function serveRenderer() {
  // SPA: real files are served as-is, every other path gets index.html.
  protocol.handle(SCHEME, (req) => {
    const { pathname } = new URL(req.url);
    let file = path.normalize(path.join(RENDERER, decodeURIComponent(pathname)));
    if (!file.startsWith(RENDERER) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(RENDERER, "index.html");
    return net.fetch(require("node:url").pathToFileURL(file).toString());
  });
}

function stampPlayerReferer() {
  // Custom-scheme pages send no Referer; the gate trusts the desktop origin for dashboard previews.
  const filter = { urls: [`${config.playerOrigin}/*`] };
  session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, cb) => {
    if (!details.requestHeaders.Referer && !details.requestHeaders.referer) details.requestHeaders.Referer = `${ORIGIN}/`;
    cb({ requestHeaders: details.requestHeaders });
  });
}

// ---------------- IPC ----------------

function send(win, payload) {
  const job = jobs.get(payload.jobId);
  if (job) {
    job.phase = payload.phase;
    job.progress = payload.progress;
    refreshTray();
  }
  if (!win.isDestroyed()) win.webContents.send("dhara:progress", payload);
}

function registerIpc() {
  ipcMain.handle("dhara:getRefresh", () => getRefresh());
  ipcMain.handle("dhara:setRefresh", (_e, token) => setRefresh(token));
  ipcMain.handle("dhara:encoders", async () => {
    const enc = await detectEncoder();
    return { hardware: enc === "libx264" ? null : enc };
  });

  ipcMain.handle("dhara:pickFiles", async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const r = await dialog.showOpenDialog(win, {
      title: "Choose videos",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Videos", extensions: ["mp4", "mov", "mkv", "webm", "m4v", "avi", "mts", "wmv", "flv"] }],
    });
    return r.canceled ? [] : r.filePaths.map((p) => ({ path: p, name: path.basename(p), size: fs.statSync(p).size }));
  });

  ipcMain.handle("dhara:probe", (_e, file) => probe(file));

  ipcMain.handle("dhara:transcode", async (e, jobId, file, opts) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "dhara-"));
    const job = { ac: new AbortController(), workDir, name: path.basename(file), total: 0, sent: 0, phase: "transcoding", progress: 0, uploaded: false };
    jobs.set(jobId, job);
    refreshTray({ force: true });
    let last = 0;
    const result = await transcode({
      input: file,
      workDir,
      heights: opts.heights,
      keyHex: opts.keyHex,
      keyUri: opts.keyUri,
      segmentSeconds: opts.segmentSeconds,
      signal: job.ac.signal,
      onProgress: (p) => {
        const now = Date.now();
        if (now - last > 250 || p >= 1) {
          last = now;
          send(win, { jobId, phase: "transcoding", progress: p, detail: undefined });
        }
      },
    });
    job.total = result.sizeBytes + (result.hasThumbnail ? fs.statSync(path.join(workDir, "out", "thumb.jpg")).size : 0);
    send(win, { jobId, phase: "transcoding", progress: 1, detail: result.encoder === "libx264" ? "software encoder" : "hardware encoder" });
    return result;
  });

  ipcMain.handle("dhara:upload", async (e, jobId, urls) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const job = jobs.get(jobId);
    if (!job) throw new Error("Unknown upload job");
    await uploadAll({
      outDir: path.join(job.workDir, "out"),
      urls,
      signal: job.ac.signal,
      onBytes: (n) => {
        job.sent += n;
        send(win, { jobId, phase: "uploading", progress: job.total ? job.sent / job.total : 0 });
      },
    });
    job.uploaded = true;
  });

  ipcMain.handle("dhara:cancel", (_e, jobId) => jobs.get(jobId)?.ac.abort());
  ipcMain.handle("dhara:cleanup", (_e, jobId) => {
    const job = jobs.get(jobId);
    if (job) fs.rmSync(job.workDir, { recursive: true, force: true });
    jobs.delete(jobId);
    if (job?.uploaded && mainWindow && !mainWindow.isVisible()) {
      finishedWhileHidden += 1;
      if (!jobs.size && Notification.isSupported()) {
        const n = new Notification({
          title: "Uploads finished",
          body: `${finishedWhileHidden} video${finishedWhileHidden > 1 ? "s" : ""} uploaded to dhara.`,
        });
        n.on("click", showWindow);
        n.show();
      }
    }
    refreshTray({ force: true });
  });
}

app.on("second-instance", () => app.isReady() && showWindow());
// Windows logoff/shutdown must not be blocked by the hide-on-close handler.
app.on("session-end", () => (quitting = true));

app.whenReady().then(() => {
  if (process.platform === "win32") app.setAppUserModelId("app.dhara.desktop"); // notifications + taskbar grouping
  serveRenderer();
  stampPlayerReferer();
  registerIpc();
  createWindow({ show: !startedHidden() });
  createTray();
  app.on("activate", showWindow); // macOS: clicking the dock icon brings the window back
});

app.on("before-quit", (e) => {
  quitting = true;
  const busy = [...jobs.values()].length;
  if (!busy) return;
  const choice = dialog.showMessageBoxSync({
    type: "warning",
    buttons: ["Keep uploading", "Quit anyway"],
    defaultId: 0,
    message: "Videos are still being compressed or uploaded.",
    detail: "Quitting now cancels them. You'll need to upload them again.",
  });
  if (choice === 0) {
    quitting = false;
    e.preventDefault();
  } else for (const j of jobs.values()) j.ac.abort();
});

// The tray keeps dhara alive: closing the window never quits on its own.
app.on("window-all-closed", () => {});
