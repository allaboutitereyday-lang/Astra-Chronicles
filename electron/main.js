const { app, BrowserWindow, shell, dialog } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");

const isDev = !app.isPackaged && process.env.NODE_ENV !== "production";

// The game's API routes need a server, so the desktop app runs the bundled Next.js
// standalone server (built by scripts/build-electron.cjs) on this machine only.
// The port is fixed on purpose: saves live in the browser storage of
// http://127.0.0.1:<port>, and a different port would look like an empty save list.
const SERVER_PORT = 47831;
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`;
let serverProcess = null;

function userDataFile(name) {
  return path.join(app.getPath("userData"), name);
}

/** Reads KEY=VALUE lines from the user's settings file (OPENROUTER_API_KEY, COMFYUI_URL, ...). */
function readUserEnv() {
  const file = userDataFile("astra.env");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      [
        "# Astra Chronicles desktop settings. Restart the app after editing.",
        "# Your OpenRouter key (https://openrouter.ai/keys). The game needs it to write the story.",
        "OPENROUTER_API_KEY=",
        "",
      ].join("\n")
    );
  }
  const env = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return { env, file };
}

/**
 * The server only answers requests that carry an access key. On the desktop the player
 * runs their own server, so a random key is made on first launch and handed to the page.
 */
function localAccessKey() {
  const file = userDataFile("local-access.json");
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    if (saved && typeof saved.key === "string" && saved.key.length >= 20) return saved.key;
  } catch {}
  const key = `DESKTOP-${crypto.randomBytes(18).toString("hex")}`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ key }));
  return key;
}

function serverScriptPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "app-server", "server.js")
    : path.join(__dirname, "..", ".next", "standalone", "server.js");
}

function waitForServer(timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(`${SERVER_URL}/`, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (serverProcess && serverProcess.exitCode !== null) {
          reject(new Error(`the game server stopped (exit code ${serverProcess.exitCode})`));
        } else if (Date.now() - started > timeoutMs) {
          reject(new Error("the game server did not start in time"));
        } else {
          setTimeout(attempt, 250);
        }
      });
      req.setTimeout(2000, () => req.destroy());
    };
    attempt();
  });
}

async function startServer(accessKey, userEnv) {
  const script = serverScriptPath();
  if (!fs.existsSync(script)) {
    throw new Error(`game server not found at ${script}. Build it with: node scripts/build-electron.cjs`);
  }
  const dataDir = userDataFile("data");
  fs.mkdirSync(dataDir, { recursive: true });
  const logFile = fs.openSync(userDataFile("server.log"), "w");

  serverProcess = spawn(process.execPath, [script], {
    cwd: path.dirname(script),
    env: {
      ...process.env,
      ...userEnv,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: "production",
      PORT: String(SERVER_PORT),
      HOSTNAME: "127.0.0.1",
      ASTRA_DATA_DIR: dataDir,
      ALLOWED_USERS: JSON.stringify({ [accessKey]: { name: "Desktop player", maxTurns: 0, role: "tester" } }),
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", logFile, logFile],
    windowsHide: true,
  });
  await waitForServer(45000);
}

function stopServer() {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill();
  }
  serverProcess = null;
}

function createWindow(accessKey) {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 720,
    title: "Astra Chronicles",
    backgroundColor: "#09090b",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Open external links in default OS browser rather than inside Electron
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http:") || url.startsWith("https:")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  if (isDev) {
    // Clear stale dev caches on startup to prevent Turbopack module factory desync
    mainWindow.webContents.session.clearCache();

    // Enable F5 / Ctrl+R hard reload in dev
    mainWindow.webContents.on("before-input-event", (event, input) => {
      if (input.key === "F5" || (input.control && input.key.toLowerCase() === "r")) {
        mainWindow.webContents.session.clearCache().then(() => {
          mainWindow.webContents.reloadIgnoringCache();
        });
      }
    });

    // Development mode: Connect to local Next.js dev server
    mainWindow.loadURL("http://localhost:3000");
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    // Hand the page this install's access key, unless the player already set one.
    let keyChecked = false;
    mainWindow.webContents.on("did-finish-load", () => {
      if (keyChecked) return;
      keyChecked = true;
      mainWindow.webContents
        .executeJavaScript(
          `(() => { if (localStorage.getItem("astra_access_key")) return false; localStorage.setItem("astra_access_key", ${JSON.stringify(accessKey)}); return true; })()`
        )
        .then((setNow) => {
          if (setNow) mainWindow.webContents.reload();
        })
        .catch(() => {});
    });
    mainWindow.loadURL(SERVER_URL);
  }
}

// One copy at a time: a second one could not use the fixed port.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    let accessKey = null;
    if (!isDev) {
      try {
        accessKey = localAccessKey();
        const { env: userEnv, file: envFile } = readUserEnv();
        await startServer(accessKey, userEnv);
        if (!userEnv.OPENROUTER_API_KEY && !process.env.OPENROUTER_API_KEY) {
          dialog.showMessageBox({
            type: "info",
            title: "Astra Chronicles needs an OpenRouter key",
            message: "The story is written by AI models reached through OpenRouter.",
            detail: `Put your key (from https://openrouter.ai/keys) after OPENROUTER_API_KEY= in:\n\n${envFile}\n\nthen restart the app.`,
          });
        }
      } catch (err) {
        dialog.showErrorBox(
          "Astra Chronicles could not start",
          `${err.message}\n\nIf another program uses port ${SERVER_PORT}, close it and try again. Details: ${userDataFile("server.log")}`
        );
        stopServer();
        app.quit();
        return;
      }
    }
    createWindow(accessKey);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow(accessKey);
      }
    });
  });
}

app.on("before-quit", stopServer);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

