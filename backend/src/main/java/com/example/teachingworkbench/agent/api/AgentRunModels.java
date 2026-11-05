package com.example.teachingworkbench.agent.api;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;
import java.util.UUID;

public final class AgentRunModels {
    private AgentRunModels() {}

    public record ClaimRequest(@NotNull UUID conversationId,
                               @NotBlank @Pattern(regexp = "[a-f0-9]{64}") String fingerprint,
                               @NotBlank @Size(max = 16000) String inputJson) {}
    public record FinishRequest(@NotNull UUID ownerToken,
                                @NotBlank @Pattern(regexp = "COMPLETED|FAILED") String state,
                                @NotNull @Size(max = 128000) String resultJson) {}
    public record CheckpointRequest(@NotNull UUID ownerToken,
                                    @jakarta.validation.constraints.Min(0) int expectedVersion,
                                    @NotBlank @Size(max = 512000) String checkpointJson) {}
    public record ResumeRequest(@NotNull UUID conversationId) {}
    public record RunView(UUID requestId, UUID conversationId, UUID ownerToken, String state,
                          String inputJson, String resultJson, OffsetDateTime leaseUntil, boolean claimed,
                          String checkpointJson, int checkpointVersion) {}
    public record LatestRunView(RunView run) {}
}
