export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

type Session = {
  updatedAt: number;
  turns: ConversationTurn[];
};

export class ConversationSessionStore {
  private readonly sessions = new Map<string, Session>();

  constructor(
    private readonly maxTurns = 8,
    private readonly ttlMs = 30 * 60 * 1_000,
  ) {}

  get(workspaceId: string, conversationId: string): ConversationTurn[] {
    const key = this.key(workspaceId, conversationId);
    const session = this.sessions.get(key);
    if (!session) return [];
    if (Date.now() - session.updatedAt > this.ttlMs) {
      this.sessions.delete(key);
      return [];
    }
    return session.turns.map((turn) => ({ ...turn }));
  }

  append(workspaceId: string, conversationId: string, turns: ConversationTurn[]): void {
    const key = this.key(workspaceId, conversationId);
    const existing = this.get(workspaceId, conversationId);
    const nextTurns = [...existing, ...turns]
      .filter((turn) => turn.content.trim().length > 0)
      .slice(-this.maxTurns);
    this.sessions.set(key, { updatedAt: Date.now(), turns: nextTurns });
  }

  private key(workspaceId: string, conversationId: string) {
    return `${workspaceId}:${conversationId}`;
  }
}
