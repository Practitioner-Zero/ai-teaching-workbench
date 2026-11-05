export function messageText(content: unknown) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((item) => typeof item === "string" ? item : "text" in item ? String(item.text) : "").join("");
  return "AI 助手没有返回可展示的内容。";
}
