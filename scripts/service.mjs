// Run Pokite as a per-user launchd agent: started at login, restarted whenever
// it exits, independent of any terminal or app that launched it.
//   node scripts/service.mjs install | uninstall | restart | status
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { stateDirectory } from "../server/state-paths.mjs";

export const LABEL = "local.pokite.server";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const plist = path.join(os.homedir(), "Library/LaunchAgents", LABEL + ".plist");
const domain = `gui/${process.getuid()}`;
const target = `${domain}/${LABEL}`;

const xml = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const launchctl = (...args) =>
  execFileSync("/bin/launchctl", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export function installed() {
  return fs.existsSync(plist);
}
// Whether the installed agent serves this state directory and checkout, so
// start/stop with another POCKET_STATE_DIR (tests, second installs) stay manual.
export function manages() {
  let contents;
  try {
    contents = fs.readFileSync(plist, "utf8");
  } catch {
    return false;
  }
  return contents.includes(`<key>POCKET_STATE_DIR</key><string>${xml(stateDirectory())}</string>`) &&
    contents.includes(`<string>${xml(path.join(root, "server/index.mjs"))}</string>`);
}
function printed() {
  try {
    return launchctl("print", target);
  } catch {
    return null;
  }
}
export function loaded() {
  return printed() !== null;
}
const runningPid = () => Number(/^\s*pid = (\d+)/m.exec(printed() || "")?.[1]) || null;

function render() {
  const local = stateDirectory();
  const owned = path.join(local, "runtime/node");
  const node = fs.existsSync(owned) ? owned : process.execPath;
  const log = path.join(local, "server.log");
  // launchd starts with a bare PATH; agents shell out to brew-installed CLIs.
  const PATH = [...new Set([path.dirname(process.execPath), "/opt/homebrew/bin",
    "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":");
  const env = { POCKET_STATE_DIR: local, PATH,
    ...(process.env.POKITE_CONFIG ? { POKITE_CONFIG: path.resolve(process.env.POKITE_CONFIG) } : {}) };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(path.join(root, "server/index.mjs"))}</string>
  </array>
  <key>WorkingDirectory</key><string>${xml(root)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(env).map(([k, v]) => `    <key>${k}</key><string>${xml(v)}</string>`).join("\n")}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>ExitTimeOut</key><integer>60</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}

// Wait for a fresh server-state.json from a live process listening on its port.
async function ready(since, timeout = 20000) {
  const file = path.join(stateDirectory(), "server-state.json");
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const state = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Date.parse(state.startedAt) >= since) {
        process.kill(state.pid, 0);
        const response = await fetch(`http://127.0.0.1:${state.port}/`, {
          signal: AbortSignal.timeout(2000),
        }).catch(() => null);
        if (response) return state;
      }
    } catch {}
    await delay(300);
  }
  throw Error("Service did not become ready; see " + path.join(stateDirectory(), "server.log"));
}

// Stop the agent (draining like npm run stop) and keep it stopped until the
// next start or login.
export async function stop() {
  const pid = runningPid();
  if (!loaded()) return false;
  launchctl("bootout", target);
  for (const deadline = Date.now() + 65000; pid && Date.now() < deadline; await delay(100))
    try { process.kill(pid, 0); } catch { break; }
  return true;
}

export async function start() {
  if (runningPid()) return ready(0);
  const since = Date.now() - 1000;
  if (loaded()) launchctl("kickstart", target);
  else launchctl("bootstrap", domain, plist);
  return ready(since);
}

export async function install() {
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.mkdirSync(stateDirectory(), { recursive: true, mode: 0o700 });
  await stop();
  fs.writeFileSync(plist, render(), { mode: 0o644 });
  return start();
}

export async function uninstall() {
  await stop();
  fs.rmSync(plist, { force: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] || "status";
  try {
    if (command === "install") {
      const state = await install();
      console.log(`Installed ${LABEL}: starts at login and restarts on exit. PID ${state.pid}, port ${state.port}`);
    } else if (command === "uninstall") {
      await uninstall();
      console.log(`Removed ${LABEL}; Pokite is stopped. Use node scripts/start.mjs to run it once.`);
    } else if (command === "restart") {
      if (!installed()) throw Error("Not installed; run node scripts/service.mjs install");
      const since = Date.now() - 1000;
      if (loaded()) launchctl("kickstart", "-k", target);
      else launchctl("bootstrap", domain, plist);
      const state = await ready(since);
      console.log(`Pokite restarted, PID ${state.pid}, port ${state.port}`);
    } else if (command === "status") {
      console.log(JSON.stringify({ label: LABEL, installed: installed(), loaded: loaded(), plist }, null, 2));
    } else throw Error("Usage: node scripts/service.mjs install | uninstall | restart | status");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
