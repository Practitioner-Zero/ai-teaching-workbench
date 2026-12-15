package com.example.teachingworkbench.agent.api;

import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmationPreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmationResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonSchedulePreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.LessonView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringSchedulePreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.RecurringScheduleResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentRef;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectRef;
import com.example.teachingworkbench.compensation.domain.LessonType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public final class AgentApiModels {
    private AgentApiModels() {
    }

    public record CreateLessonCandidateRequest(
            @NotNull @Valid CreateLessonRequest command,
            @NotBlank @Size(max = 1_000) String sourceMessage,
            @NotBlank @Size(max = 120) String idempotencyKey) {
    }

    public record LessonCandidateView(
            UUID id,
            String status,
            LessonSchedulePreview preview,
            OffsetDateTime expiresAt,
            LessonView executedLesson) {
    }

    public enum LessonMutationType {
        UPDATE,
        CANCEL
    }

    public record LessonMutationCommand(
            @NotNull LessonMutationType type,
            @NotNull UUID lessonId,
            @PositiveOrZero long expectedVersion,
            UUID subjectId,
            LessonType lessonType,
            List<UUID> participantIds,
            OffsetDateTime plannedStartAt,
            Integer plannedDurationMinutes,
            @Size(max = 500) String reason) {
    }

    public record CreateLessonMutationCandidateRequest(
            @NotNull @Valid LessonMutationCommand command,
            @NotBlank @Size(max = 1_000) String sourceMessage,
            @NotBlank @Size(max = 120) String idempotencyKey) {
    }

    public record LessonMutationCandidatePreview(
            LessonMutationType type,
            LessonView before,
            LessonSchedulePreview after,
            String reason) {
    }

    public record LessonMutationCandidateView(
            UUID id,
            String status,
            LessonMutationCandidatePreview preview,
            OffsetDateTime expiresAt,
            LessonView executedLesson) {
    }

    public record CreateConfirmationCandidateRequest(
            @NotNull @Valid ConfirmLessonRequest command,
            @NotBlank @Size(max = 1_000) String sourceMessage,
            @NotBlank @Size(max = 120) String idempotencyKey) {
    }

    public record ConfirmationCandidateView(
            UUID id,
            String status,
            ConfirmationPreview preview,
            OffsetDateTime expiresAt,
            ConfirmationResponse executedConfirmation) {
    }

    public record CreateRecurringScheduleCandidateRequest(
            @NotNull @Valid RecurringScheduleRequest command,
            @NotBlank @Size(max = 1_000) String sourceMessage,
            @NotBlank @Size(max = 120) String idempotencyKey) {
    }

    public record RecurringScheduleCandidatePreview(
            SubjectRef subject,
            LessonType lessonType,
            java.util.List<StudentRef> participants,
            RecurringSchedulePreview schedule) {
    }

    public record RecurringScheduleCandidateView(
            UUID id,
            String status,
            RecurringScheduleCandidatePreview preview,
            OffsetDateTime expiresAt,
            RecurringScheduleResponse executedSchedule) {
    }

    public record ConversationTurn(
            @NotBlank @Pattern(regexp = "user|assistant") String role,
            @NotBlank @Size(max = 32_000) String content) {
    }

    public record SaveConversationMemoryRequest(
            @NotBlank @Size(max = 2_000) String summary,
            @NotNull @Size(max = 6) List<@Valid ConversationTurn> recentTurns) {
    }

    public record ConversationMemoryView(
            UUID conversationId,
            String summary,
            List<ConversationTurn> recentTurns,
            List<AgentPreferenceView> preferences,
            OffsetDateTime updatedAt) {
    }

    public record SaveResponseStylePreferenceRequest(
            @NotBlank @Pattern(regexp = "CONCISE|DETAILED") String value) {
    }

    public record AgentPreferenceView(String key, String value, OffsetDateTime updatedAt) {
    }

    public record CreateKnowledgeRuleRequest(
            @NotBlank @Size(max = 120) String title,
            @NotBlank @Size(max = 2_000) String content) {
    }

    public record UpdateKnowledgeRuleRequest(
            @NotBlank @Size(max = 120) String title,
            @NotBlank @Size(max = 2_000) String content,
            @NotBlank @Pattern(regexp = "ACTIVE|INACTIVE") String status) {
    }

    public record KnowledgeRuleView(
            UUID id,
            String title,
            String content,
            String source,
            String status,
            OffsetDateTime createdAt,
            OffsetDateTime updatedAt) {
    }

    public record KnowledgeRuleCandidateCommand(
            @NotBlank @Size(max = 120) String title,
            @NotBlank @Size(max = 2_000) String content) {
    }

    public record CreateKnowledgeRuleCandidateRequest(
            @NotNull @Valid KnowledgeRuleCandidateCommand command,
            @NotBlank @Size(max = 1_000) String sourceMessage,
            @NotBlank @Size(max = 120) String idempotencyKey) {
    }

    public record KnowledgeRuleCandidateView(
            UUID id,
            String status,
            KnowledgeRuleCandidateCommand preview,
            OffsetDateTime expiresAt,
            KnowledgeRuleView executedRule) {
    }

    public enum CatalogMutationType {
        CREATE_STUDENT,
        UPDATE_STUDENT,
        CREATE_SUBJECT,
        UPDATE_SUBJECT
    }

    public record CatalogMutationCommand(
            @NotNull CatalogMutationType type,
            UUID targetId,
            @Size(max = 100) String displayName,
            @Size(max = 32) String grade,
            @Size(max = 255) String disambiguationNote,
            @Size(max = 100) String subjectName,
            WorkbenchApiModels.CatalogStatus status) {
        public CatalogMutationCommand(
                CatalogMutationType type,
                UUID targetId,
                String displayName,
                String disambiguationNote,
                String subjectName,
                WorkbenchApiModels.CatalogStatus status) {
            this(type, targetId, displayName, null, disambiguationNote, subjectName, status);
        }
    }

    public record CreateCatalogMutationCandidateRequest(
            @NotNull @Valid CatalogMutationCommand command,
            @NotBlank @Size(max = 1_000) String sourceMessage,
            @NotBlank @Size(max = 120) String idempotencyKey) {
    }

    public record CatalogMutationCandidatePreview(
            CatalogMutationType type,
            String entityLabel,
            String beforeDisplay,
            String afterDisplay,
            String beforeStatus,
            String afterStatus) {
    }

    public record CatalogMutationCandidateView(
            UUID id,
            String status,
            CatalogMutationCandidatePreview preview,
            OffsetDateTime expiresAt,
            UUID executedEntityId) {
    }
}
