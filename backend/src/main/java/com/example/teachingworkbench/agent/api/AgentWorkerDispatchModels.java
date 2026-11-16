package com.example.teachingworkbench.agent.api;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;
import java.util.UUID;

public final class AgentWorkerDispatchModels {
    private AgentWorkerDispatchModels() {}

    public record CreateRequest(@NotNull UUID workspaceId, @NotNull UUID requestId,
                                @NotNull UUID conversationId, @NotBlank @Size(max = 16000) String inputJson) {}
    public record DispatchView(UUID dispatchId, UUID workspaceId, UUID requestId,
                               UUID conversationId, String status, OffsetDateTime expiresAt) {}
    public record LookupResponse(DispatchView dispatch) {}
    public record ClaimView(DispatchView dispatch, String inputJson, UUID leaseToken, String grantToken,
                            OffsetDateTime leaseUntil, OffsetDateTime grantExpiresAt) {}
    public record LeaseRequest(@NotNull UUID leaseToken) {}
    public record LookupRequest(@NotNull UUID workspaceId, @NotNull UUID requestId, @NotNull UUID conversationId) {}
    public record FinishRequest(@NotNull UUID leaseToken, @NotNull @Pattern(regexp = "COMPLETED|FAILED|CANCELLED") String status) {}
}
