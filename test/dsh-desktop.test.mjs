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
    const ctx = { connection: { authenticatedUrl: base => base + "/?token=test" },
      webServer: { protocol: "http:", port: 12345 },
      on: (_, fn) => disposers.push(fn) };
    apply(ctx, { file });
    assert.equal(readDesktopHost(file).origin, "http://127.0.0.1:12345");
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    apply(ctx, { file });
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
    const valid = { pid: process.pid, generation: "one", url: "http://127.0.0.1:12345/?token=test" };
    for (const record of [{ ...valid, url: "https://example.com/?token=test" }, { ...valid, pid: 2147483647 }]) {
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

test("Desktop reconnect pairs on changed ports without replaying accepted prompts or using the old web endpoint", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pokite-desktop-"));
  const servers = [];
  const file = path.join(dir, "host.json");
  const dsh = new Dsh("http://127.0.0.1:1", { desktopStateFile: file, authFile: path.join(dir, "auth.json") });
  try {
    for (const generation of ["first", "second"]) {
      let paired = 0;
      const server = http.createServer((req, res) => {
        if (req.url === "/?token=" + generation) {
          paired++;
          res.writeHead(303, { "set-cookie": `auth=${generation}; Max-Age=3600`, location: "/" });
        } else res.writeHead(req.headers.cookie === `auth=${generation}` ? 200 : 401);
        res.end();
      });
      servers.push(server);
      await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, generation,
        url: `http://127.0.0.1:${server.address().port}/?token=${generation}` }), { mode: 0o600 });
      assert.equal(await dsh.reachable(), true);
      assert.equal(paired, 1);
      assert.equal(await dsh.reachable(), true);
      assert.equal(paired, 1);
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
