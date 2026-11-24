import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import {
  discoverHermesGateway,
  HermesGatewayClient,
} from "./hermes-desktop-client.mjs";

const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
function decode(value) {
  try {
    const result = JSON.parse(Buffer.from(value, "base64url").toString());
    if (
      Array.isArray(result) &&
      result.length === 2 &&
      result.every((v) => typeof v === "string")
    )
      return result;
  } catch {}
  throw Object.assign(new Error("Invalid Hermes identifier"), { status: 400 });
}
const unavailable = () =>
  Object.assign(new Error("请打开 Hermes Desktop，等待其后台服务就绪。"), {
    delivery: "not-sent",
  });
const text = (content) =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .filter((p) => p?.type === "text")
          .map((p) => p.text || "")
          .join("\n")
      : "";

export class HermesDesktop {
  constructor(
    home,
    { discover = discoverHermesGateway, Client = HermesGatewayClient } = {},
  ) {
    this.home = home;
    this.discover = discover;
    this.Client = Client;
    this.supportsVirtualProjects = true;
    this.clients = new Map();
    this.created = new Map();
    this.watchPaths = [{ path: home, recursive: true }];
  }
  profiles() {
    const root = path.join(this.home, "profiles");
    const names = fs.existsSync(root)
      ? fs
          .readdirSync(root, { withFileTypes: true })
          .filter((x) => x.isDirectory())
          .map((x) => x.name)
      : [];
    return ["default", ...names.filter((x) => /^[a-zA-Z0-9_-]+$/.test(x))];
  }
  rows() {
    const rows = [];
    for (const profile of this.profiles()) {
      const file = path.join(
        this.home,
        profile === "default" ? "" : "profiles/" + profile,
        "state.db",
      );
      if (!fs.existsSync(file)) continue;
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        // Hermes 0.23 records Desktop sessions as source 'local', created_source 'desktop'.
        const columns = new Set(
          db.prepare("PRAGMA table_info(sessions)").all().map((c) => c.name),
        );
        const desktop = columns.has("created_source")
          ? "(s.source = 'desktop' OR s.created_source = 'desktop')"
          : "s.source = 'desktop'";
        // Hermes's own picker rule: roots plus branch/reset children. Sub-agent
        // runs and compression continuations are part of their root session.
        const marker = (name) =>
          `CASE WHEN json_valid(s.model_config) THEN json_extract(s.model_config, '$.${name}') END`;
        const listable = !columns.has("parent_session_id")
          ? "1"
          : `(s.parent_session_id IS NULL OR ${marker("_branched_from")} IS NOT NULL OR ${marker("_reset_from")} IS NOT NULL
              OR EXISTS (SELECT 1 FROM sessions p WHERE p.id = s.parent_session_id AND p.end_reason IN
                ('branched','session_reset','session_switch','idle','daily','suspended','resume_pending_expired')))
             AND ${marker("_delegate_from")} IS NULL`;
        // An untitled session is named by its first user message, as Hermes does.
        const preview = db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='messages'")
          .get()
          ? `CASE WHEN COALESCE(s.title,'') = '' THEN (SELECT m.content FROM messages m
              WHERE m.session_id = s.id AND m.role = 'user' AND typeof(m.content) = 'text'
              ORDER BY m.timestamp, m.id LIMIT 1) END`
          : "NULL";
        // Metadata only: never parse entire transcripts to populate navigation.
        for (const row of db
          .prepare(
            `SELECT s.id, s.title, ${preview} AS preview, s.cwd, s.model, s.started_at, s.last_activity_at AS last_active, s.message_count, s.end_reason
             FROM sessions s WHERE ${desktop} AND ${listable} AND COALESCE(s.archived,0)=0 AND COALESCE(s.hidden,0)=0
             ORDER BY COALESCE(s.last_activity_at,s.started_at) DESC`,
          )
          .all()) {
          rows.push({ ...row, profile });
        }
      } finally {
        db.close();
      }
    }
    return rows;
  }
  // profile name -> client for every profile the running gateway serves.
  async connections() {
    if (this.discovering) return this.discovering;
    if (Date.now() < (this.discoveredUntil || 0)) return this.clients;
    this.discovering = (async () => {
      let gateway = null;
      try {
        gateway = await this.discover(this.home);
      } catch {}
      if (gateway?.instanceId !== this.instanceId) {
        this.clients = new Map();
        this.instanceId = gateway?.instanceId;
        for (const profile of gateway?.profiles.keys() || [])
          this.clients.set(profile, new this.Client(gateway, profile));
      }
      this.discoveredUntil = Date.now() + 2000;
      return this.clients;
    })().finally(() => {
      this.discovering = null;
    });
    return this.discovering;
  }
  async live() {
    if (this.liveCache && Date.now() < this.liveCache.until) return this.liveCache.rows;
    const clients = await this.connections();
    const rows = [];
    for (const [profile, client] of clients) {
      try {
        const { sessions = [] } = await client.session((c) =>
          c.rpc("session.active_list"),
        );
        for (const s of sessions) rows.push({ ...s, profile });
      } catch {}
    }
    this.liveCache = { rows, until: Date.now() + 1500 };
    return rows;
  }
  subscribeChanges(notify) {
    // Native in-memory progress need not change the session database.
    const timer = setInterval(notify, 2000);
    timer.unref?.();
    return () => clearInterval(timer);
  }
  projectId(row) {
    return encode([row.profile, row.cwd || ""]);
  }
  row(row, live, clients = this.clients) {
    // session_key is the stored ID; the authority feed names it session_id.
    const active = live.find(
      (s) =>
        s.profile === row.profile &&
        (s.session_key || s.session_id || s.id) === row.id,
    );
    const writable = clients.has(row.profile);
    return {
      id: encode([row.profile, row.id]),
      projectId: this.projectId(row),
      title:
        row.title ||
        String(row.preview || "").replace(/\s+/g, " ").trim().slice(0, 60) ||
        "未命名会话",
      model: row.model,
      status:
        active?.running === true ||
        ["working", "starting", "running"].includes(active?.status)
          ? "running"
          : active?.status === "waiting"
            ? "waiting"
            : "idle",
      updatedAt: new Date(
        (row.last_active || row.started_at || 0) * 1000,
      ).toISOString(),
      revision:
        String(row.message_count) + ":" + (row.last_active || row.started_at),
      canReply: writable,
      readOnly: !writable,
      ...(!writable
        ? {
            readOnlyReason:
              clients.size
                ? "Hermes 后台服务未加载此 profile。"
                : "请打开 Hermes Desktop，等待其后台服务就绪。",
          }
        : {}),
    };
  }
  async projects() {
    return [
      ...new Map(
        this.rows().map((row) => [
          this.projectId(row),
          {
            id: this.projectId(row),
            name:
              (row.profile === "default" ? "" : row.profile + " · ") +
              (row.cwd ? path.basename(row.cwd) : "其他会话"),
            path: row.cwd || "",
            virtual: !row.cwd,
            canCreate: !!row.cwd,
          },
        ]),
      ).values(),
    ];
  }
  async sessions(projectId) {
    const live = await this.live();
    return this.rows()
      .filter((row) => this.projectId(row) === projectId)
      .map((row) => this.row(row, live));
  }
  find(id) {
    const [profile, storedId] = decode(id);
    const row =
      this.rows().find((r) => r.profile === profile && r.id === storedId) ||
      this.created.get(id);
    if (!row)
      throw Object.assign(new Error("Hermes session not found"), {
        status: 404,
      });
    return row;
  }
  async client(profile) {
    const client = (await this.connections()).get(profile);
    if (!client) throw unavailable();
    return client;
  }
  async page(row, offset = 0) {
    const client = await this.client(row.profile);
    const result = await client.get(
      `/api/sessions/${encodeURIComponent(row.id)}/messages?` +
        new URLSearchParams({
          profile: row.profile,
          limit: "60",
          offset: String(offset),
          order: "latest",
        }),
    );
    return {
      messages: result.messages
        .filter(
          (m) =>
            ["user", "assistant"].includes(m.role) &&
            m.display_kind !== "hidden",
        )
        .map((m) => ({
          id: String(m.id),
          role: m.role,
          text: text(m.content),
          time: m.timestamp
            ? new Date(m.timestamp * 1000).toISOString()
            : undefined,
        }))
        .filter((m) => m.text),
      hasMore: result.messages.length === 60,
      historyCursor: String(offset + 60),
    };
  }
  async detail(id) {
    const row = this.find(id);
    const [live, history] = await Promise.all([this.live(), this.page(row)]);
    const detail = this.row(row, live);
    return {
      ...detail,
      ...history,
      executionProgress:
        detail.status === "running"
          ? "Hermes 正在处理这条会话"
          : detail.status === "waiting"
            ? "等待在 Hermes Desktop 中确认"
            : undefined,
      pending: [],
    };
  }
  async history(id, cursor) {
    if (!/^\d+$/.test(cursor) || Number(cursor) > 1000000)
      throw new Error("Invalid history cursor");
    return this.page(this.find(id), Number(cursor));
  }
  async models() {
    return {
      options: [],
      canSwitch: false,
      reason: "沿用 Hermes Desktop 当前模型",
    };
  }
  // Attach (without the transcript), then admit the prompt into Hermes's own
  // per-session FIFO. input_id makes a retried queue item the same admission.
  async send(id, message, requestId) {
    const row = this.find(id);
    const client = await this.client(row.profile);
    const inputId =
      "pokite-" +
      createHash("sha256")
        .update(String(requestId || randomUUID()))
        .digest("hex")
        .slice(0, 32);
    const receipt = await client.session(async (c) => {
      let attached;
      try {
        attached = await c.rpc("session.resume", {
          session_id: row.id,
          omit_messages: true,
        });
      } catch (error) {
        throw Object.assign(error, { delivery: "not-sent" });
      }
      try {
        return await c.rpc(
          "prompt.submit",
          {
            session_id: attached.session_id || row.id,
            text: message,
            input_id: inputId,
          },
          60000,
        );
      } catch (error) {
        // An answered refusal admitted nothing; a lost answer stays uncertain.
        if (error.refused) error.delivery = "not-sent";
        throw error;
      }
    });
    this.liveCache = null;
    this.onChange?.();
    return { accepted: true, status: receipt?.status };
  }
  async create(project) {
    const [profile, cwd] = decode(project.id);
    if (
      !(await this.projects()).some((p) => p.id === project.id && p.canCreate)
    )
      throw new Error("请选择已有项目");
    const client = await this.client(profile);
    const result = await client.session((c) =>
      // "gui" is Desktop's surface: the session lists in Desktop and here.
      c.rpc("session.create", { cwd, cwd_explicit: true, source: "gui" }),
    );
    const storedId = result.stored_session_id || result.session_id;
    if (typeof storedId !== "string" || !storedId)
      throw new Error("Hermes 未返回会话编号");
    const id = encode([profile, storedId]);
    this.created.set(id, {
      id: storedId,
      profile,
      cwd,
      started_at: Date.now() / 1000,
      message_count: 0,
    });
    return { id, projectId: project.id };
  }
  close() {
    this.clients = new Map();
    this.instanceId = undefined;
  }
}
