import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { HermesDesktop } from "../server/hermes-desktop.mjs";

const stored = {
  id: "stored",
  profile: "default",
  cwd: "/project",
  title: "Test",
  message_count: 1,
  started_at: 1,
};
const id = Buffer.from(JSON.stringify(["default", "stored"])).toString(
  "base64url",
);
function fixture({ status, resume, submit } = {}) {
  const calls = [];
  const adapter = new HermesDesktop("/fixture");
  adapter.rows = () => [stored];
  const client = {
    async get(route) {
      calls.push(route);
      return {
        messages: [
          { id: 1, role: "user", content: "hello", timestamp: 1 },
          { id: 2, role: "tool", content: "private tool result" },
        ],
      };
    },
    async session(work) {
      return work({
        async rpc(method, params) {
          calls.push([method, params]);
          if (method === "session.active_list")
            return {
              sessions: status
                ? [{ id: "runtime", session_key: "stored", status }]
                : [],
            };
          if (method === "session.resume")
            return resume ? resume() : { session_id: "runtime" };
          if (method === "prompt.submit")
            return submit ? submit() : { status: "queued", admission_id: "a" };
        },
      });
    },
  };
  adapter.connections = async () => new Map([["default", client]]);
  adapter.clients = new Map([["default", client]]);
  return { adapter, calls };
}
const rpcs = (calls) => calls.filter(Array.isArray).map(([m]) => m);

test("Hermes attaches without the transcript, then submits to the resolved live ID", async () => {
  const { adapter, calls } = fixture();
  assert.equal((await adapter.send(id, "phone", "req-1")).accepted, true);
  const resume = calls.find(([m]) => m === "session.resume");
  assert.deepEqual(resume[1], { session_id: "stored", omit_messages: true });
  const submit = calls.find(([m]) => m === "prompt.submit");
  assert.equal(submit[1].session_id, "runtime");
  assert.equal(submit[1].text, "phone");
  // Never ends the session: closing a viewer without detach leaves it open.
  assert.ok(!rpcs(calls).includes("session.detach"));
});
test("Hermes reuses one input ID per queue request so retries are one admission", async () => {
  const first = fixture(), second = fixture(), other = fixture();
  await first.adapter.send(id, "phone", "req-1");
  await second.adapter.send(id, "phone", "req-1");
  await other.adapter.send(id, "phone", "req-2");
  const input = ({ calls }) => calls.find(([m]) => m === "prompt.submit")[1].input_id;
  assert.match(input(first), /^pokite-[0-9a-f]{32}$/);
  assert.equal(input(first), input(second));
  assert.notEqual(input(first), input(other));
});
test("Hermes refusals are not-sent, a lost answer stays uncertain", async () => {
  const refusedResume = fixture({
    resume: () => { throw Object.assign(Error("not_found"), { refused: true }); },
  });
  await assert.rejects(refusedResume.adapter.send(id, "x", "r"), (e) => e.delivery === "not-sent");
  assert.ok(!rpcs(refusedResume.calls).includes("prompt.submit"));
  const refusedSubmit = fixture({
    submit: () => { throw Object.assign(Error("permission_denied"), { refused: true }); },
  });
  await assert.rejects(refusedSubmit.adapter.send(id, "x", "r"), (e) => e.delivery === "not-sent");
  const lost = fixture({
    submit: () => { throw Object.assign(Error("connection lost"), { sent: true }); },
  });
  await assert.rejects(lost.adapter.send(id, "x", "r"), (e) => e.delivery === undefined);
});
test("Hermes maps live status and hides tool messages", async () => {
  for (const [status, expected] of [["working", "running"], ["starting", "running"], ["waiting", "waiting"], ["idle", "idle"]]) {
    const { adapter } = fixture({ status });
    const detail = await adapter.detail(id);
    assert.equal(detail.status, expected);
    assert.deepEqual(detail.messages.map((m) => m.text), ["hello"]);
  }
});
test("Hermes is read-only and not-sent while its gateway is unavailable", async () => {
  const { adapter } = fixture();
  adapter.connections = async () => new Map();
  adapter.clients = new Map();
  assert.equal(adapter.row(stored, []).readOnly, true);
  await assert.rejects(adapter.send(id, "x", "r"), (e) => e.delivery === "not-sent");
  await assert.rejects(adapter.history(id, "-1"));
  await assert.rejects(adapter.history(id, "NaN"));
});
test("Hermes lists sessions Desktop created under the gateway (source local)", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pokite-hermes-"));
  const db = new DatabaseSync(path.join(home, "state.db"));
  db.exec(`CREATE TABLE sessions (id TEXT, source TEXT, created_source TEXT, title TEXT, cwd TEXT,
    model TEXT, started_at REAL, last_activity_at REAL, message_count INT, end_reason TEXT,
    archived INT, hidden INT)`);
  const insert = db.prepare("INSERT INTO sessions (id, source, created_source, started_at) VALUES (?, ?, ?, ?)");
  insert.run("legacy", "desktop", null, 1);
  insert.run("local-new", "local", "desktop", 2);
  insert.run("cli", "local", null, 3);
  insert.run("bot", "discord", null, 4);
  db.close();
  const ids = new HermesDesktop(home).rows().map((r) => r.id);
  assert.deepEqual(ids, ["local-new", "legacy"]);
});
test("Hermes hides sub-agent runs and compression continuations, and names untitled sessions", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pokite-hermes-"));
  const db = new DatabaseSync(path.join(home, "state.db"));
  db.exec(`CREATE TABLE sessions (id TEXT, source TEXT, created_source TEXT, title TEXT, cwd TEXT,
    model TEXT, model_config TEXT, parent_session_id TEXT, started_at REAL, last_activity_at REAL,
    message_count INT, end_reason TEXT, archived INT, hidden INT);
    CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, timestamp REAL)`);
  const insert = db.prepare(`INSERT INTO sessions (id, source, title, model_config, parent_session_id,
    end_reason, started_at) VALUES (?, 'desktop', ?, ?, ?, ?, ?)`);
  insert.run("root", "Root", null, null, "compression", 1);
  insert.run("delegate", null, JSON.stringify({ _delegate_from: "root" }), "root", "agent_close", 2);
  insert.run("continuation", null, "{}", "root", null, 3);
  insert.run("branch", "Branch", JSON.stringify({ _branched_from: "root" }), "root", null, 4);
  insert.run("broken", "Broken config", "not json", null, null, 5);
  insert.run("untitled", null, null, null, null, 6);
  const message = db.prepare("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)");
  message.run("untitled", "assistant", "hello", 1);
  message.run("untitled", "user", "  first\n question  ", 2);
  message.run("untitled", "user", "second", 3);
  db.close();
  const adapter = new HermesDesktop(home);
  const rows = adapter.rows();
  assert.deepEqual(rows.map((r) => r.id).sort(), ["branch", "broken", "root", "untitled"]);
  const untitled = rows.find((r) => r.id === "untitled");
  assert.equal(adapter.row(untitled, [], new Map()).title, "first question");
});
