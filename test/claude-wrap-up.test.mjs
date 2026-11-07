import test from "node:test";
import assert from "node:assert/strict";
import { desktopWrapUps, remoteMessages } from "../server/claude-desktop-events.mjs";
import { ClaudeDesktopRemote } from "../server/claude-desktop-remote.mjs";

const wrap = { type: "tool_use", id: "tool-card", name: "mcp__ccd_turn__wrap_up",
  input: { recap: "Five updates", ask: "Which first?", actions: [
    { label: "Review", message: "Review the changes and show a draft." },
    { label: "Delegate", message: "Delegate to the original brand session." },
  ] } };
test("Desktop recap, question and exact action messages survive remote event parsing", () => {
  const event = { sequence_num: "2", created_at: "now", payload: {
    type: "assistant", uuid: "a", message: { content: [{ type: "text", text: "Intro" }, wrap] },
  } };
  const result = remoteMessages([event, event]);
  assert.deepEqual(result.messages.map(m => m.text), ["Intro", "Five updates\n\nWhich first?"]);
  assert.deepEqual(result.messages[1].choices, wrap.input.actions);
  assert.equal(result.messages[1].id, "a:tool-card");
  assert.deepEqual(result.acceptedRequestIds, []);
});
test("only the exact Desktop wrap-up tool becomes a card; malformed choices are excluded", () => {
  assert.deepEqual(desktopWrapUps([{ ...wrap, name: "other_wrap_up" }], "a"), []);
  const cards = desktopWrapUps([{ ...wrap, input: { recap: "Summary", actions: [null,
    { label: "bad", message: 1 }, { label: "", message: "text" }, wrap.input.actions[0]] } }], "a");
  assert.equal(cards[0].choices.length, 1);
  assert.equal(desktopWrapUps([{ ...wrap, input: { recap: "Summary" } }], "a")[0].text, "Summary");
  assert.deepEqual(desktopWrapUps([{ ...wrap, input: { actions: wrap.input.actions } }], "a"), []);
});
test("a page containing only a Desktop card is visible without fetching unrelated older messages", async () => {
  let reads = 0;
  const adapter = new ClaudeDesktopRemote("/fixture", { client: {
    request: async () => { reads++; return { data: [{ sequence_num: "1", payload: {
      type: "assistant", uuid: "a", message: { content: [wrap] },
    } }], next_cursor: "older" }; }, close() {},
  } });
  try {
    const page = await adapter.page({ id: "s", remoteId: "cse_s", revision: "one", scope: "a:o" });
    assert.equal(reads, 1);
    assert.equal(page.messages[0].choices.length, 2);
    assert.equal(page.hasMore, true);
  } finally { await adapter.close(); }
});
