import assert from "node:assert/strict";
import test from "node:test";
import { ConversationSessionStore } from "./session-store.js";

test("同一会话只保留最近轮次，且不同工作区互相隔离", () => {
  const store = new ConversationSessionStore(2, 60_000);
  store.append("workspace-a", "conversation-a", [
    { role: "user", content: "第一句" },
    { role: "assistant", content: "第一答" },
    { role: "user", content: "第二句" },
  ]);

  assert.deepEqual(store.get("workspace-a", "conversation-a"), [
    { role: "assistant", content: "第一答" },
    { role: "user", content: "第二句" },
  ]);
  assert.deepEqual(store.get("workspace-b", "conversation-a"), []);
});

test("会话过期后不再返回历史", async () => {
  const store = new ConversationSessionStore(4, 1);
  store.append("workspace-a", "conversation-a", [{ role: "user", content: "测试" }]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(store.get("workspace-a", "conversation-a"), []);
});
