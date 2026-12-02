package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentConversationService;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/conversations")
public class AgentConversationController {
    private final AgentConversationService service;

    public AgentConversationController(AgentConversationService service) { this.service = service; }

    @GetMapping
    public AgentConversationService.Page<AgentConversationService.Conversation> list(
            @PathVariable UUID workspaceId, @RequestParam(defaultValue = "0") int offset) {
        return service.list(workspaceId, offset);
    }

    @GetMapping("/{conversationId}")
    public AgentConversationService.Page<AgentConversationService.Turn> history(
            @PathVariable UUID workspaceId, @PathVariable UUID conversationId,
            @RequestParam(defaultValue = "0") int offset) {
        return service.history(workspaceId, conversationId, offset);
    }

    @PostMapping("/{conversationId}/rewind")
    public AgentConversationService.RewindResult rewind(
            @PathVariable UUID workspaceId, @PathVariable UUID conversationId,
            @RequestBody(required = false) RewindRequest request) {
        return service.rewind(workspaceId, conversationId, request == null ? null : request.requestId());
    }

    @DeleteMapping("/{conversationId}")
    public AgentConversationService.DeleteResult delete(
            @PathVariable UUID workspaceId, @PathVariable UUID conversationId) {
        return service.delete(workspaceId, conversationId);
    }

    public record RewindRequest(UUID requestId) {}
}
