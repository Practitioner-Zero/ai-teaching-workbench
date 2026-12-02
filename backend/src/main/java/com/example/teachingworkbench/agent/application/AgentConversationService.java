package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.persistence.AgentMemoryMapper;
import com.example.teachingworkbench.agent.persistence.AgentRunMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

@Service
@Transactional(readOnly = true)
public class AgentConversationService {
    private static final int MAX_RECENT_RUN_PAIRS = 6;
    private final AgentRunMapper mapper;
    private final AgentMemoryMapper memoryMapper;
    private final WorkbenchService workbench;
    private final ObjectMapper json;

    public AgentConversationService(AgentRunMapper mapper, AgentMemoryMapper memoryMapper, WorkbenchService workbench, ObjectMapper json) {
        this.mapper = mapper; this.memoryMapper = memoryMapper; this.workbench = workbench; this.json = json;
    }

    public Page<Conversation> list(UUID workspaceId, int offset) {
        workbench.getBootstrap(workspaceId);
        checkOffset(offset);
        var rows = mapper.conversations(workspaceId, offset);
        var items = rows.stream().limit(30).map(row -> {
            var first = mapper.first(workspaceId, row.conversationId());
            String message = first == null ? "" : message(first.inputJson());
            return new Conversation(row.conversationId(), message.isBlank() ? "教学安排" : message.substring(0, Math.min(48, message.length())), row.updatedAt());
        }).toList();
        return new Page<>(items, rows.size() > 30 ? offset + 30 : null);
    }

    public Page<Turn> history(UUID workspaceId, UUID conversationId, int offset) {
        workbench.getBootstrap(workspaceId);
        checkOffset(offset);
        var rows = mapper.history(workspaceId, conversationId, offset);
        return new Page<>(rows.stream().limit(30).map(row -> new Turn(row.requestId(), row.conversationId(),
                message(row.inputJson()), row.state(), response(row), row.createdAt())).toList(),
                rows.size() > 30 ? offset + 30 : null);
    }

    private JsonNode response(AgentRunMapper.Row row) {
        if (!"COMPLETED".equals(row.state()) || row.resultJson() == null) return null;
        try {
            var saved = json.readTree(row.resultJson());
            var response = saved.path("response");
            if (saved.path("version").asInt() != 1 || !response.isObject() || !response.path("answer").isString()
                    || !"QUERY_OR_CANDIDATE".equals(response.path("mode").asText())) return null;
            // Browser projection deliberately excludes owner tokens, checkpoints and raw tool data.
            var safe = json.createObjectNode();
            for (String key : List.of("answer", "mode", "traceId", "candidate", "candidates", "clarification", "notices", "knowledgeSources")) {
                if (response.has(key)) safe.set(key, response.get(key));
            }
            return safe;
        } catch (Exception error) { return null; }
    }

    private String message(String input) {
        try {
            var value = json.readTree(input).path("message");
            return value.isString() ? value.asText() : "";
        } catch (Exception error) { return ""; }
    }

    @Transactional
    public RewindResult rewind(UUID workspaceId, UUID conversationId, UUID fromRequestId) {
        workbench.getBootstrap(workspaceId);
        if (fromRequestId == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "缺少要改写的提问标识。");
        }
        mapper.lockWorkspace(workspaceId);
        if (mapper.active(workspaceId, conversationId) > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CONVERSATION_BUSY", "上一条请求仍在处理，请稍后再改写。");
        }
        AgentRunMapper.Row target = mapper.find(workspaceId, fromRequestId);
        if (target == null || !conversationId.equals(target.conversationId())) {
            return new RewindResult(0);
        }
        int removed = mapper.deleteFrom(workspaceId, conversationId, target.createdAt(), target.requestId());
        List<AgentRunMapper.Row> remaining = mapper.completedChronological(workspaceId, conversationId);
        memoryMapper.deleteTurns(workspaceId, conversationId);
        if (remaining.isEmpty()) {
            memoryMapper.deleteConversation(workspaceId, conversationId);
        } else {
            int start = Math.max(0, remaining.size() - MAX_RECENT_RUN_PAIRS);
            memoryMapper.upsertConversation(new AgentMemoryMapper.ConversationMemoryInsert(workspaceId, conversationId, ""));
            int turnIndex = 0;
            for (int i = start; i < remaining.size(); i++) {
                AgentRunMapper.Row run = remaining.get(i);
                String userText = message(run.inputJson());
                JsonNode reply = response(run);
                String assistantText = reply != null && reply.path("answer").isString() ? reply.path("answer").asText() : "";
                if (!userText.isBlank()) {
                    memoryMapper.insertTurn(new AgentMemoryMapper.ConversationTurnInsert(workspaceId, conversationId, turnIndex++, "user", userText));
                }
                if (!assistantText.isBlank()) {
                    memoryMapper.insertTurn(new AgentMemoryMapper.ConversationTurnInsert(workspaceId, conversationId, turnIndex++, "assistant", assistantText));
                }
            }
        }
        return new RewindResult(removed);
    }

    @Transactional
    public DeleteResult delete(UUID workspaceId, UUID conversationId) {
        workbench.getBootstrap(workspaceId);
        mapper.lockWorkspace(workspaceId);
        if (mapper.active(workspaceId, conversationId) > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CONVERSATION_BUSY", "这段对话仍在处理中，请稍后再删除。");
        }
        int removed = mapper.deleteConversation(workspaceId, conversationId);
        memoryMapper.deleteTurns(workspaceId, conversationId);
        memoryMapper.deleteConversation(workspaceId, conversationId);
        return new DeleteResult(removed);
    }

    private void checkOffset(int offset) {
        if (offset < 0 || offset > 100000) throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "请重新打开会话列表。");
    }

    public record Page<T>(List<T> items, Integer nextOffset) {}
    public record Conversation(UUID conversationId, String title, OffsetDateTime updatedAt) {}
    public record Turn(UUID requestId, UUID conversationId, String message, String state, JsonNode response, OffsetDateTime createdAt) {}
    public record RewindResult(int removed) {}
    public record DeleteResult(int removed) {}
}
