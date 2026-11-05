package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.ConfirmationCandidateView;
import com.example.teachingworkbench.agent.api.AgentApiModels.CreateConfirmationCandidateRequest;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmLessonRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmationPreview;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.ConfirmationResponse;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentConfirmationCandidateService {
    private static final String COMMAND_TYPE = "CONFIRM_LESSON";
    private static final String READY = "READY_FOR_CONFIRMATION";
    private static final String EXECUTED = "EXECUTED";

    private final AgentCandidateMapper mapper;
    private final AgentApprovalService approvals;
    private final WorkbenchService workbenchService;

    public AgentConfirmationCandidateService(AgentCandidateMapper mapper, WorkbenchService workbenchService, AgentApprovalService approvals) {
        this.approvals = approvals;
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional
    public ConfirmationCandidateView create(
            UUID workspaceId,
            UUID lessonId,
            CreateConfirmationCandidateRequest request) {
        String payload = encode(lessonId, request.command());
        AgentCandidateMapper.CandidateRow existing = mapper.findByIdempotencyKey(workspaceId, request.idempotencyKey());
        if (existing != null) {
            if (!COMMAND_TYPE.equals(existing.commandType()) || !payload.equals(existing.commandPayload())) {
                throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT", "同一 AI 请求不能生成不同的课后确认候选，请重新发起请求",
                        Map.of("candidateId", existing.id()));
            }
            return new ConfirmationCandidateView(existing.id(), existing.status(),
                    workbenchService.previewLessonConfirmation(workspaceId, lessonId, request.command()), existing.expiresAt(), null);
        }
        ConfirmationPreview preview = workbenchService.previewLessonConfirmation(workspaceId, lessonId, request.command());
        UUID id = UUID.randomUUID();
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(10);
        mapper.insert(new AgentCandidateMapper.CandidateInsert(id, workspaceId, COMMAND_TYPE, request.idempotencyKey(), payload, "", expiresAt));
        return new ConfirmationCandidateView(id, READY, preview, expiresAt, null);
    }

    @Transactional
    public ConfirmationCandidateView execute(UUID workspaceId, UUID lessonId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = requireConfirmationCandidate(workspaceId, candidateId);
        approvals.require(candidate);
        ParsedCommand command = command(candidate.commandPayload());
        if (!lessonId.equals(command.lessonId())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_LESSON_MISMATCH", "候选不属于当前课程，请刷新后重试", Map.of());
        }
        if (EXECUTED.equals(candidate.status())) {
            ConfirmationResponse response = workbenchService.confirmLesson(workspaceId, lessonId, candidate.idempotencyKey(), command.request());
            return new ConfirmationCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), response);
        }
        if (!READY.equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_NOT_EXECUTABLE", "课后确认候选已过期或状态已变化，请重新生成",
                    Map.of("status", candidate.status()));
        }
        if (mapper.markExecuting(workspaceId, candidateId) == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_STATUS_CHANGED", "课后确认候选状态已变化，请刷新后重试", Map.of());
        }
        ConfirmationResponse response = workbenchService.confirmLesson(workspaceId, lessonId, candidate.idempotencyKey(), command.request());
        mapper.markExecuted(workspaceId, candidateId);
        return new ConfirmationCandidateView(candidate.id(), EXECUTED, null, candidate.expiresAt(), response);
    }

    private AgentCandidateMapper.CandidateRow requireConfirmationCandidate(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = mapper.find(workspaceId, candidateId);
        if (candidate == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "课后确认候选不存在", Map.of("candidateId", candidateId));
        }
        if (!COMMAND_TYPE.equals(candidate.commandType())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_TYPE_MISMATCH", "候选命令类型不匹配，请刷新后重试", Map.of());
        }
        return candidate;
    }

    private String encode(UUID lessonId, ConfirmLessonRequest request) {
        String attendees = request.actualAttendeeStudentIds() == null ? "" : request.actualAttendeeStudentIds().stream()
                .map(UUID::toString).sorted().reduce((left, right) -> left + "," + right).orElse("");
        String note = request.note() == null ? "" : Base64.getUrlEncoder().withoutPadding()
                .encodeToString(request.note().getBytes(StandardCharsets.UTF_8));
        return lessonId + "|" + request.expectedVersion() + "|" + request.outcomeCode().name() + "|"
                + (request.actualStartAt() == null ? "" : request.actualStartAt()) + "|" + request.actualDurationMinutes()
                + "|" + attendees + "|" + request.teacherConfirmedHeadcount() + "|" + note;
    }

    private ParsedCommand command(String payload) {
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 8) throw new IllegalStateException("候选课后确认数据无法解析");
        List<UUID> attendeeIds = parts[5].isBlank() ? List.of()
                : Arrays.stream(parts[5].split(",")).map(UUID::fromString).toList();
        String note = parts[7].isBlank() ? null : new String(Base64.getUrlDecoder().decode(parts[7]), StandardCharsets.UTF_8);
        ConfirmLessonRequest request = new ConfirmLessonRequest(Long.parseLong(parts[1]), LessonOutcome.valueOf(parts[2]),
                parts[3].isBlank() ? null : OffsetDateTime.parse(parts[3]), Integer.parseInt(parts[4]), attendeeIds,
                Integer.parseInt(parts[6]), note);
        return new ParsedCommand(UUID.fromString(parts[0]), request);
    }

    private record ParsedCommand(UUID lessonId, ConfirmLessonRequest request) {
    }
}
