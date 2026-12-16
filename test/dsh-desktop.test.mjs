import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Dsh } from "../server/dsh.mjs";
import { readDesktopHost } from "../server/dsh-desktop.mjs";
import { apply } from "../server/dsh-desktop-bridge.mjs";

test("Desktop bridge publishes private credentials and preserves a newer generation on disposal", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pokite-desktop-"));
  try {
    const file = path.join(dir, "host.json");
    const disposers = [];
    const verifiers = [];
    const peer = { principal: { kind: "owner" } };
    const ctx = { webServer: { getOrigin: () => "http://127.0.0.1:12345" },
      connection: { createPeer: ({ principal }) => (assert.equal(principal.kind, "owner"), peer),
        authentication: { register: (provider) => verifiers.push(provider) } },
      on: (_, fn) => disposers.push(fn) };
    apply(ctx, { file });
    const host = readDesktopHost(file);
    assert.equal(host.origin, "http://127.0.0.1:12345");
    assert.equal(host.url, "http://127.0.0.1:12345/");
    // Only the published credential, alone, admits the owner Peer.
    const admit = (cookie) => verifiers[0].authenticate({ headers: new Headers(cookie ? { cookie } : {}) });
    assert.equal(admit(host.cookie), peer);
    assert.equal(admit("other=1; " + host.cookie), peer);
    assert.equal(admit(undefined), undefined);
    assert.equal(admit(host.cookie.slice(0, -1) + "x"), undefined);
    assert.equal(admit(host.cookie + "; " + host.cookie), undefined);
    assert.equal(verifiers[0].authenticate({ headers: { cookie: host.cookie } }), peer);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    apply(ctx, { file });
    assert.notEqual(readDesktopHost(file).cookie, host.cookie);
    disposers[0]();
    assert.ok(readDesktopHost(file));
    disposers[1]();
    assert.throws(() => readDesktopHost(file), { code: "DSH_DESKTOP_UNAVAILABLE" });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Desktop discovery rejects remote addresses, dead processes, symlinks and public credentials", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pokite-desktop-"));
  try {
    const file = path.join(dir, "host.json");
    const valid = { pid: process.pid, generation: "one", url: "http://127.0.0.1:12345/",
      cookie: "pokite-dsh-bridge=" + "a".repeat(43) };
    assert.ok(readDesktopHost((fs.writeFileSync(file, JSON.stringify(valid), { mode: 0o600 }), file)));
    fs.unlinkSync(file);
    for (const record of [{ ...valid, url: "https://example.com/" }, { ...valid, pid: 2147483647 },
        { ...valid, url: "http://127.0.0.1:12345/?token=test" }, { ...valid, cookie: "other=" + "a".repeat(43) },
        { ...valid, cookie: undefined }]) {
      fs.writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
      assert.throws(() => readDesktopHost(file), { code: "DSH_DESKTOP_UNAVAILABLE" });
    }
    fs.writeFileSync(file, JSON.stringify(valid));
    fs.chmodSync(file, 0o644);
    assert.throws(() => readDesktopHost(file));
    fs.chmodSync(file, 0o600);
    fs.symlinkSync(file, path.join(dir, "link"));
    assert.throws(() => readDesktopHost(path.join(dir, "link")));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Desktop reconnect follows changed ports and credentials without replaying accepted prompts or using the old web endpoint", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pokite-desktop-"));
  const servers = [];
  const file = path.join(dir, "host.json");
  const dsh = new Dsh("http://127.0.0.1:1", { desktopStateFile: file, authFile: path.join(dir, "auth.json") });
  try {
    for (const generation of ["first", "second"]) {
      const cookie = "pokite-dsh-bridge=" + generation.padEnd(43, "x");
      const server = http.createServer((req, res) => {
        res.writeHead(req.headers.cookie === cookie ? 200 : 401);
        res.end();
      });
      servers.push(server);
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, generation, cookie,
        url: `http://127.0.0.1:${server.address().port}/` }), { mode: 0o600 });
      assert.equal(await dsh.reachable(), true);
      assert.equal(await dsh.reachable(), true);
      dsh.acceptedPrompts.set("s\nrequest", Date.now());
    }
    assert.deepEqual(await dsh.send("s", "not replayed", "request"), { accepted: true });
    fs.unlinkSync(file);
    await assert.rejects(dsh.reachable(), { code: "DSH_DESKTOP_UNAVAILABLE" });
  } finally {
    dsh.close();
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Model catalog follows its 0.3 route and falls back to the 0.2 one", async () => {
  for (const [served, expected] of [["models/catalog", 1], ["session/modelCatalog", 2]]) {
    const dsh = new Dsh("http://127.0.0.1:1");
    const calls = [];
    dsh.remote.call = async (route) => {
      calls.push(route);
      if (route !== served) throw Object.assign(Error("HTTP 404"), { httpStatus: 404 });
      return { groups: [] };
    };
    assert.deepEqual(await dsh.modelCatalog(), { groups: [] });
    assert.equal(calls.length, expected);
    await dsh.modelCatalog();
    assert.equal(calls.at(-1), served);
    assert.equal(calls.length, expected + 1);
    dsh.close();
  }
});
