import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import express from "express";
import { chromium, webkit } from "playwright";
import { remoteMessages } from "../server/claude-desktop-events.mjs";

const app = express();
app.use(express.static("dist"));
const server = http.createServer(app);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
await fs.mkdir("artifacts/claude-wrap-up", { recursive: true });
const action = "先复验 ime#17 和 mem#1，验完给我看留言草稿。";
const parsed = remoteMessages([{ sequence_num: "1", created_at: "2026-10-24T00:00:00Z",
  payload: { type: "assistant", uuid: "a", message: { content: [{ type: "tool_use",
    name: "mcp__ccd_turn__wrap_up", id: "card", input: {
      recap: "有 5 条新动态，尚未回复。", ask: "先做哪件？",
      actions: [{ label: "复验 ime#17、mem#1", message: action }],
    } }] } } }]);
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      for (const width of [390, 1280]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [], sent = [];
        page.on("pageerror", error => errors.push(error.message));
        let messages = structuredClone(parsed.messages);
        await page.addInitScript(() => localStorage.setItem("agent", "claudeDesktopCode"));
        await page.route("**/api/**", async route => {
          const request = route.request(), url = new URL(request.url());
          let data = {};
          if (url.pathname === "/api/agents") data = [{ id: "claudeDesktopCode", name: "Claude Desktop Code", connected: true, capabilities: { reply: true } }];
          else if (url.pathname.endsWith("/projects")) data = [{ id: "p", name: "Workspace", path: "/tmp", canCreate: false }];
          else if (url.pathname.endsWith("/models")) data = { options: [], canSwitch: false };
          else if (url.pathname.endsWith("/sessions")) data = { items: [{ id: "s", title: "Desktop question", status: "idle" }] };
          else if (url.pathname.endsWith("/messages") && request.method() === "POST") {
            const body = request.postDataJSON();
            sent.push(body);
            messages.push({ id: "reply", role: "user", text: body.text });
            data = { accepted: true };
          } else data = { id: "s", projectId: "p", title: "Desktop question", status: "idle", canReply: true, messages, pending: [] };
          await route.fulfill({ json: data });
        });
        await page.goto(base + "/#token=fixture");
        await page.locator(".session").first().click();
        const choice = page.getByRole("button", { name: "复验 ime#17、mem#1", exact: true });
        await choice.waitFor();
        assert.ok(await page.getByText("先做哪件？", { exact: false }).count());
        const input = page.getByRole("textbox", { name: /消息|Message/ });
        await input.fill("我的补充");
        await choice.click();
        assert.equal(await input.inputValue(), "我的补充\n\n" + action);
        await choice.click();
        assert.equal(await input.inputValue(), "我的补充\n\n" + action);
        assert.equal(sent.length, 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({ path: `artifacts/claude-wrap-up/${engine.name()}-${width}.png` });
        await page.getByRole("button", { name: /^(发送|Send)$/ }).click();
        await page.waitForFunction(() => !!document.querySelector(".user-bubble"));
        assert.equal(sent.length, 1);
        assert.equal(sent[0].text, "我的补充\n\n" + action);
        assert.equal(await choice.isDisabled(), true);
        assert.deepEqual(errors, []);
        await page.close();
        console.log(engine.name(), width, "card, draft preservation, deduplication and send passed");
      }
    } finally { await browser.close(); }
  }
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
