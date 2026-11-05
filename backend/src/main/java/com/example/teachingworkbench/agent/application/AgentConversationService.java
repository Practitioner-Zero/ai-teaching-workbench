package com.example.teachingworkbench.agent.application;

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
    private final AgentRunMapper mapper;
    private final WorkbenchService workbench;
    private final ObjectMapper json;

    public AgentConversationService(AgentRunMapper mapper, WorkbenchService workbench, ObjectMapper json) {
        this.mapper = mapper; this.workbench = workbench; this.json = json;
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

    private void checkOffset(int offset) {
        if (offset < 0 || offset > 100000) throw new ApiException(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED", "请重新打开会话列表。");
    }

    public record Page<T>(List<T> items, Integer nextOffset) {}
    public record Conversation(UUID conversationId, String title, OffsetDateTime updatedAt) {}
    public record Turn(UUID requestId, UUID conversationId, String message, String state, JsonNode response, OffsetDateTime createdAt) {}
}
