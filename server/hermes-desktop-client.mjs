import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import WebSocket from "ws";

// Hermes 0.23+ runs one gateway per home (launchd-supervised); Desktop, CLI and
// TUI are all clients of it. Clients mint single-use, 30-second tickets on the
// owner-only control socket, then call the loopback HTTP/WebSocket API with them.
const PROTOCOL = "hermes-gateway-v1";
const TICKET_PREFIX = "hermes-gateway-ticket.";
const unavailable = () =>
  Object.assign(new Error("Hermes 未运行：请打开 Hermes Desktop，等待其后台服务就绪。"), {
    delivery: "not-sent",
  });

function socketPath(home) {
  const direct = path.join(home, "gateway.sock");
  if (fs.existsSync(direct)) return direct;
  try {
    const target = fs.readFileSync(path.join(home, "gateway.sock.path"), "utf8").trim();
    if (target && fs.existsSync(target)) return target;
  } catch {}
  return null;
}

// One request line, one answer line, then the owner closes the socket.
export function controlQuery(home, verb, params, timeout = 5000) {
  const file = socketPath(home);
  if (!file) return Promise.reject(unavailable());
  const stat = fs.lstatSync(file);
  if (!stat.isSocket() || (process.getuid && stat.uid !== process.getuid()))
    return Promise.reject(unavailable());
  return new Promise((resolve, reject) => {
    const socket = net.connect(file);
    let buffer = "";
    const fail = () => {
      socket.destroy();
      reject(unavailable());
    };
    socket.setTimeout(timeout, fail);
    socket.on("error", fail);
    socket.on("connect", () =>
      socket.write(
        JSON.stringify({ protocol: 1, id: 1, verb, ...(params ? { params } : {}) }) + "\n",
      ),
    );
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > 1024 * 1024) return fail();
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      socket.end();
      try {
        const answer = JSON.parse(buffer.slice(0, end));
        if (answer?.ok !== true || typeof answer.result !== "object")
          throw Error(answer?.error || "Hermes control request refused");
        resolve(answer.result);
      } catch (error) {
        reject(Object.assign(error, { delivery: "not-sent" }));
      }
    });
  });
}

const profileName = (home, profileId) =>
  path.resolve(profileId) === path.resolve(home)
    ? "default"
    : path.dirname(path.resolve(profileId)) === path.join(path.resolve(home), "profiles")
      ? path.basename(profileId)
      : null;

export async function discoverHermesGateway(home) {
  if (process.platform === "win32") throw unavailable();
  const identity = await controlQuery(home, "identify");
  const origin = new URL(identity.api_origin);
  if (
    identity.runtime_protocol !== 1 ||
    typeof identity.instance_id !== "string" ||
    origin.protocol !== "http:" ||
    !["127.0.0.1", "[::1]"].includes(origin.hostname) ||
    !Array.isArray(identity.served_profiles)
  )
    throw unavailable();
  const profiles = new Map();
  for (const { profile_id } of identity.served_profiles) {
    const name = typeof profile_id === "string" && profileName(home, profile_id);
    if (name && /^[a-zA-Z0-9_-]+$/.test(name)) profiles.set(name, profile_id);
  }
  return { home, instanceId: identity.instance_id, origin: origin.origin, profiles };
}

export class HermesGatewayClient {
  constructor(gateway, profile) {
    this.gateway = gateway;
    this.profile = profile;
    this.profileId = gateway.profiles.get(profile);
  }
  async ticket(purpose) {
    const grant = await controlQuery(this.gateway.home, "session-ticket", {
      profile_id: this.profileId,
      instance_id: this.gateway.instanceId,
      purpose,
    });
    if (grant.instance_id !== this.gateway.instanceId || typeof grant.ticket !== "string")
      throw unavailable();
    return grant.ticket;
  }
  async get(route) {
    const ticket = await this.ticket("native-http");
    let response;
    try {
      response = await fetch(this.gateway.origin + route, {
        headers: { "x-hermes-gateway-ticket": ticket },
        signal: AbortSignal.timeout(20000),
        redirect: "error",
      });
    } catch {
      throw Object.assign(new Error("Hermes 连接中断"), { delivery: "not-sent" });
    }
    if (!response.ok)
      throw Object.assign(new Error(`Hermes 请求失败（HTTP ${response.status}）`), {
        status: response.status,
      });
    return response.json();
  }
  // A short-lived WebSocket. Closing it without `session.detach` leaves any
  // attached session open: Hermes only ends a session on an explicit detach.
  async connect() {
    const ticket = await this.ticket("interactive");
    const ws = new WebSocket(
      this.gateway.origin.replace(/^http/, "ws") + "/api/ws",
      [PROTOCOL, TICKET_PREFIX + ticket],
      { handshakeTimeout: 10000, maxPayload: 16 * 1024 * 1024 },
    );
    const pending = new Map();
    let sequence = 0;
    const closed = () => {
      for (const { reject } of pending.values())
        reject(Object.assign(new Error("Hermes 连接中断，无法确认是否已提交"), { sent: true }));
      pending.clear();
    };
    ws.on("message", (raw) => {
      let frame;
      try {
        frame = JSON.parse(raw);
      } catch {
        return;
      }
      const waiter = pending.get(frame?.id);
      if (!waiter) return;
      pending.delete(frame.id);
      if (frame.error)
        waiter.reject(
          Object.assign(new Error(frame.error.message || "Hermes 拒绝了请求"), {
            refused: true,
            data: frame.error.data,
          }),
        );
      else waiter.resolve(frame.result ?? {});
    });
    ws.on("close", closed);
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", () => reject(unavailable()));
    });
    if (ws.protocol !== PROTOCOL) {
      ws.terminate();
      throw Object.assign(new Error("Hermes 协议版本不兼容"), { delivery: "not-sent" });
    }
    ws.on("error", () => {});
    return {
      rpc(method, params = {}, timeout = 30000) {
        if (ws.readyState !== WebSocket.OPEN)
          return Promise.reject(Object.assign(new Error("Hermes 连接中断"), { delivery: "not-sent" }));
        const id = ++sequence;
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            reject(Object.assign(new Error("Hermes 响应超时，无法确认是否已提交"), { sent: true }));
          }, timeout);
          pending.set(id, {
            resolve: (value) => (clearTimeout(timer), resolve(value)),
            reject: (error) => (clearTimeout(timer), reject(error)),
          });
          ws.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
        });
      },
      close() {
        ws.close();
      },
    };
  }
  async session(work) {
    const connection = await this.connect();
    try {
      return await work(connection);
    } finally {
      connection.close();
    }
  }
}
