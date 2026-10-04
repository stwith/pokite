import test from "node:test";
import assert from "node:assert/strict";
import { Codex, Penguin } from "../server/adapters.mjs";
test("Codex recovery blocks all creation and sending before native access", async () => {
  const c = new Codex("test", "/tmp");
  const calls = [];
  c.detail = async () => ({ canReply: true, pending: [], status: "completed" });
  c.rpc.call = async (method, payload) => {
    calls.push({ method, payload });
    return { turn: { id: "turn" } };
  };
  await assert.rejects(
    c.send("thread", "hello", "request", { model: "selected-model" }),
    /写入保护/,
  );
  await assert.rejects(c.create({ nativeId: "project" }), /写入保护/);
  assert.equal(calls.length, 0);
});
test("Penguin catalog strips credentials and disables existing-session changes", async () => {
  const p = new Penguin();
  p.call = async (endpoint) =>
    endpoint.includes("/sessions/")
      ? { session: { provider: "custom", modelId: "model-a" } }
      : {
          defaultModel: { provider: "custom", modelId: "model-a" },
          models: [
            {
              provider: "custom",
              modelId: "model-a",
              credential: { apiKey: "never-expose", baseUrl: "private" },
            },
          ],
        };
  const catalog = await p.models({ project: "project" }, "session");
  assert.equal(catalog.canSwitch, false);
  assert.equal(JSON.stringify(catalog).includes("never-expose"), false);
  assert.equal(JSON.stringify(catalog).includes("private"), false);
});
test("Codex reader rejects native queue and settings mutations", async () => {
  const c = new Codex("test", "/tmp");
  for (const method of [
    "thread/queue/add",
    "thread/resume",
    "thread/start",
    "turn/start",
    "config/write",
    "thread/unsubscribe",
  ])
    await assert.rejects(c.rpc.call(method, {}), /只读/);
});
test("session summaries do not load transcript bodies and share read revisions", async () => {
  const c = new Codex("test", "/tmp");
  c.projects = async () => [];
  c.projectFor = () => "p";
  c.log = async () => {
    throw Error("Transcript should not be read for sidebar");
  };
  const row = await c.row({ id: "s", updatedAt: 4, preview: "Title" });
  assert.equal(row.revision, "4");
  assert.equal(row.title, "Title");
  assert.equal(row.messages, undefined);
  c.projectCache = {
    state: {
      "electron-thread-read-state-v1": {
        unreadByIdentity: { account: { "local:device": ["s"] } },
      },
    },
  };
  assert.equal((await c.row({ id: "s", updatedAt: 4 })).nativeUnread, true);
  c.projectCache.state[
    "electron-thread-read-state-v1"
  ].unreadByIdentity.account["local:device"] = [];
  assert.equal((await c.row({ id: "s", updatedAt: 4 })).nativeUnread, false);
  c.log = async () => ({
    status: "completed",
    completedAt: "different",
    messages: [],
  });
  assert.equal(
    (await c.row({ id: "s", updatedAt: 4 }, true)).revision,
    row.revision,
  );
});

test("new Codex threads read live metadata before SQLite and tolerate unavailable turn listing", async () => {
  const calls = [];
  const thread = {
    id: "new",
    updatedAt: 1,
    status: { type: "idle" },
    model: "native-model",
  };
  const c = new Codex("fixture", "/tmp", {
    control: {
      on() {},
      call: async (method, p) => {
        calls.push({ method, p });
        if (method === "model/list")
          return { data: [{ model: "native-model", isDefault: true }] };
        if (method === "thread/queue/list") return { data: [] };
        if (p.includeTurns) throw Error("list_turns is not supported yet");
        return { thread };
      },
    },
  });
  c.rpc.call = async () => {
    throw Object.assign(Error("Session not found"), { status: 404 });
  };
  c.row = async () => ({
    id: "new",
    status: "unknown",
    pending: [],
    revision: "1",
  });
  const detail = await c.detail("new");
  assert.equal(detail.status, "idle");
  assert.notEqual(detail.offline, true);
  assert.equal((await c.models({}, "new")).current, "native-model");
  await c.detail("new");
  assert.equal(calls.filter((x) => x.p.includeTurns === true).length, 1);
  c.rpc.call = async () => {
    throw Object.assign(Error("storage failure"), { status: 503 });
  };
  await assert.rejects(c.readThreadMetadata("new"), /storage failure/);
});

test("Codex sends to an already loaded Desktop thread without resuming it", async () => {
  const calls = [];
  const c = new Codex("fixture", "/tmp", {
    control: {
      on() {},
      connect: async () => {},
      call: async (method) => {
        calls.push(method);
        if (method === "thread/resume")
          throw Error("list_turns is not supported yet");
        if (method === "thread/read")
          return { thread: { status: { type: "idle" } } };
        if (method === "thread/queue/list") return { data: [] };
        if (method === "thread/queue/add")
          return { queuedSubmission: { id: "queued" } };
      },
    },
  });
  const result = await c.send("existing", "fixture", "request");
  assert.equal(result.accepted, true);
  assert.ok(!calls.includes("thread/resume"));
});
