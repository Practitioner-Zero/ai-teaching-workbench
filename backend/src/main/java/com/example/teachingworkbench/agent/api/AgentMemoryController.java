package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentMemoryService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/memory")
public class AgentMemoryController {
    private final AgentMemoryService service;

    public AgentMemoryController(AgentMemoryService service) {
        this.service = service;
    }

    @GetMapping("/conversations/{conversationId}")
    public AgentApiModels.ConversationMemoryView getConversation(
            @PathVariable UUID workspaceId,
            @PathVariable UUID conversationId) {
        return service.getConversation(workspaceId, conversationId);
    }

    @PutMapping("/conversations/{conversationId}")
    public AgentApiModels.ConversationMemoryView saveConversation(
            @PathVariable UUID workspaceId,
            @PathVariable UUID conversationId,
            @Valid @RequestBody AgentApiModels.SaveConversationMemoryRequest request) {
        return service.saveConversation(workspaceId, conversationId, request);
    }

    @PutMapping("/preferences/response-style")
    public AgentApiModels.AgentPreferenceView saveResponseStyle(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody AgentApiModels.SaveResponseStylePreferenceRequest request) {
        return service.saveResponseStyle(workspaceId, request.value());
    }

    @DeleteMapping("/preferences/response-style")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void clearResponseStyle(@PathVariable UUID workspaceId) {
        service.clearResponseStyle(workspaceId);
    }
}
