package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.agent.application.AgentServiceIdentity;
import com.example.teachingworkbench.agent.application.AgentWorkerDispatchService;
import com.example.teachingworkbench.auth.application.AuthService;
import com.example.teachingworkbench.auth.config.AuthenticationFilter;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;

import java.util.UUID;

@RestController
@RequestMapping("/api/agent/worker-dispatches")
public class AgentWorkerDispatchController {
    private final AgentWorkerDispatchService service;
    private final AgentServiceIdentity identity;
    public AgentWorkerDispatchController(AgentWorkerDispatchService service, AgentServiceIdentity identity) {
        this.service = service; this.identity = identity;
    }

    @PostMapping
    public AgentWorkerDispatchModels.DispatchView create(@Valid @RequestBody AgentWorkerDispatchModels.CreateRequest request,
                                                          HttpServletRequest http) {
        identity.require(http);
        AppUserEntity user = (AppUserEntity) http.getAttribute(AuthenticationFilter.USER_ATTRIBUTE);
        return service.create(request, user, cookie(http, AuthService.SESSION_COOKIE));
    }

    @PostMapping("/{dispatchId}/claim")
    public AgentWorkerDispatchModels.ClaimView claim(@PathVariable UUID dispatchId, HttpServletRequest http) {
        identity.require(http);
        return service.claim(dispatchId);
    }

    @PostMapping("/status")
    public AgentWorkerDispatchModels.LookupResponse status(@Valid @RequestBody AgentWorkerDispatchModels.LookupRequest request, HttpServletRequest http) {
        identity.require(http);
        return new AgentWorkerDispatchModels.LookupResponse(service.lookup(request.workspaceId(), request.requestId(), request.conversationId(),
                (AppUserEntity) http.getAttribute(AuthenticationFilter.USER_ATTRIBUTE), false));
    }

    @PostMapping("/cancel")
    public AgentWorkerDispatchModels.LookupResponse cancel(@Valid @RequestBody AgentWorkerDispatchModels.LookupRequest request, HttpServletRequest http) {
        identity.require(http);
        return new AgentWorkerDispatchModels.LookupResponse(service.lookup(request.workspaceId(), request.requestId(), request.conversationId(),
                (AppUserEntity) http.getAttribute(AuthenticationFilter.USER_ATTRIBUTE), true));
    }

    @PostMapping("/{dispatchId}/renew")
    public AgentWorkerDispatchModels.ClaimView renew(@PathVariable UUID dispatchId, @Valid @RequestBody AgentWorkerDispatchModels.LeaseRequest request, HttpServletRequest http) {
        identity.require(http);
        return service.renew(dispatchId, request.leaseToken());
    }

    @PostMapping("/{dispatchId}/finish")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void finish(@PathVariable UUID dispatchId, @Valid @RequestBody AgentWorkerDispatchModels.FinishRequest request, HttpServletRequest http) {
        identity.require(http);
        service.finish(dispatchId, request.leaseToken(), request.status());
    }

    @PostMapping("/{dispatchId}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@PathVariable UUID dispatchId, @Valid @RequestBody AgentWorkerDispatchModels.LeaseRequest request, HttpServletRequest http) {
        identity.require(http);
        service.reject(dispatchId, request.leaseToken());
    }

    private String cookie(HttpServletRequest request, String name) {
        if (request.getCookies() != null) for (var cookie : request.getCookies()) if (name.equals(cookie.getName())) return cookie.getValue();
        return null;
    }
}
