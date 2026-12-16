import fs from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

// Desktop DSH 0.3 has no token login: its own window authenticates with a
// private cookie. This bridge registers one more ordinary credential verifier
// (`connection.authentication`), owned by this plugin and minted per Host
// process, and publishes it only through a mode-0600 file Pokite reads.
export const COOKIE = "pokite-dsh-bridge";

function cookieValue(headers) {
  const cookie = typeof headers?.get === "function" ? headers.get("cookie") : headers?.cookie;
  if (typeof cookie !== "string") return undefined;
  let value;
  for (const part of cookie.split(";")) {
    const equals = part.indexOf("=");
    if (equals < 0 || part.slice(0, equals).trim() !== COOKIE) continue;
    if (value !== undefined) return undefined;
    value = part.slice(equals + 1).trim();
  }
  return value;
}

// Loaded by the existing Desktop Host through its profile plugin loader.
export const inject = ["webServer", "connection", "connection.authentication"];
export function apply(ctx, { file }) {
  const secret = randomBytes(32).toString("base64url");
  const expected = Buffer.from(secret, "ascii");
  const peer = ctx.connection.createPeer({ principal: { kind: "owner" } });
  ctx.connection.authentication.register({
    authenticate(request) {
      const value = cookieValue(request.headers);
      if (value === undefined || !/^[A-Za-z0-9_-]{43}$/.test(value)) return undefined;
      const actual = Buffer.from(value, "ascii");
      return actual.length === expected.length && timingSafeEqual(actual, expected) ? peer : undefined;
    },
  });
  const listener = new URL(ctx.webServer.getOrigin());
  if (!listener.port) throw Error("DeepSeek Harness did not expose a loopback listener");
  // Pokite connects over loopback even when the advertised URL is public.
  const url = `${listener.protocol}//127.0.0.1:${listener.port}/`;
  const record = JSON.stringify({
    pid: process.pid, url, cookie: `${COOKIE}=${secret}`, generation: randomUUID(),
  });
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}`;
  try {
    fs.writeFileSync(temporary, record, { mode: 0o600, flag: "wx" });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  ctx.on("dispose", () => {
    try {
      if (fs.readFileSync(file, "utf8") === record) fs.unlinkSync(file);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  });
}
