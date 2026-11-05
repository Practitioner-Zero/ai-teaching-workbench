package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentRunService;
import com.example.teachingworkbench.agent.application.AgentServiceIdentity;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/api/workspaces/{workspaceId}/agent/runs")
public class AgentRunController {
    private final AgentRunService service;
    private final AgentServiceIdentity identity;
    public AgentRunController(AgentRunService service, AgentServiceIdentity identity) {
        this.service = service; this.identity = identity;
    }

    @PostMapping("/{requestId}/claim")
    public AgentRunModels.RunView claim(@PathVariable UUID workspaceId, @PathVariable UUID requestId,
                                       @Valid @RequestBody AgentRunModels.ClaimRequest request, HttpServletRequest httpRequest) {
        identity.require(httpRequest);
        return service.claim(workspaceId, requestId, request);
    }
    @PutMapping("/{requestId}/checkpoint")
    public AgentRunModels.RunView checkpoint(@PathVariable UUID workspaceId, @PathVariable UUID requestId,
                                             @Valid @RequestBody AgentRunModels.CheckpointRequest request, HttpServletRequest httpRequest) {
        identity.require(httpRequest);
        return service.checkpoint(workspaceId, requestId, request);
    }
    @PostMapping("/{requestId}/resume")
    public AgentRunModels.RunView resume(@PathVariable UUID workspaceId, @PathVariable UUID requestId,
                                         @Valid @RequestBody AgentRunModels.ResumeRequest request, HttpServletRequest httpRequest) {
        identity.require(httpRequest);
        return service.resume(workspaceId, requestId, request);
    }
    @PutMapping("/{requestId}/result")
    public AgentRunModels.RunView finish(@PathVariable UUID workspaceId, @PathVariable UUID requestId,
                                        @Valid @RequestBody AgentRunModels.FinishRequest request, HttpServletRequest httpRequest) {
        identity.require(httpRequest);
        return service.finish(workspaceId, requestId, request);
    }
    @GetMapping("/conversations/{conversationId}/latest")
    public AgentRunModels.LatestRunView latest(@PathVariable UUID workspaceId, @PathVariable UUID conversationId, HttpServletRequest httpRequest) {
        identity.require(httpRequest);
        return new AgentRunModels.LatestRunView(service.latest(workspaceId, conversationId));
    }
    @GetMapping("/conversations/{conversationId}/{requestId}")
    public AgentRunModels.LatestRunView find(@PathVariable UUID workspaceId, @PathVariable UUID conversationId,
                                           @PathVariable UUID requestId, HttpServletRequest httpRequest) {
        identity.require(httpRequest);
        return new AgentRunModels.LatestRunView(service.find(workspaceId, conversationId, requestId));
    }
}
