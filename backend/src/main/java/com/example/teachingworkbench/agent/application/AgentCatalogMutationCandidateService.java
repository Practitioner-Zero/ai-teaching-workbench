package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.CatalogMutationCandidatePreview;
import com.example.teachingworkbench.agent.api.AgentApiModels.CatalogMutationCandidateView;
import com.example.teachingworkbench.agent.api.AgentApiModels.CatalogMutationCommand;
import com.example.teachingworkbench.agent.api.AgentApiModels.CatalogMutationType;
import com.example.teachingworkbench.agent.api.AgentApiModels.CreateCatalogMutationCandidateRequest;
import com.example.teachingworkbench.agent.persistence.AgentCandidateMapper;
import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.BootstrapResponse;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CatalogStatus;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateStudentRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.CreateSubjectRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateStudentRequest;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.UpdateSubjectRequest;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

@Service
public class AgentCatalogMutationCandidateService {
    private static final String READY = "READY_FOR_CONFIRMATION";
    private static final String EXECUTED = "EXECUTED";
    private static final String COMMAND_TYPE_PREFIX = "CATALOG_";

    private final AgentCandidateMapper mapper;
    private final AgentApprovalService approvals;
    private final WorkbenchService workbenchService;

    public AgentCatalogMutationCandidateService(AgentCandidateMapper mapper, WorkbenchService workbenchService, AgentApprovalService approvals) {
        this.approvals = approvals;
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional
    public CatalogMutationCandidateView create(UUID workspaceId, CreateCatalogMutationCandidateRequest request) {
        validateCommand(request.command());
        String payload = encode(request.command());
        String commandType = commandType(request.command().type());
        AgentCandidateMapper.CandidateRow existing = mapper.findByIdempotencyKey(workspaceId, request.idempotencyKey());
        if (existing != null) {
            if (!commandType.equals(existing.commandType()) || !payload.equals(existing.commandPayload())) {
                throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_IDEMPOTENCY_CONFLICT",
                        "同一 AI 请求不能生成不同的目录维护候选，请重新发起请求", Map.of());
            }
            return new CatalogMutationCandidateView(existing.id(), existing.status(), preview(workspaceId, request.command()), existing.expiresAt(), existing.executedEntityId());
        }
        CatalogMutationCandidatePreview preview = preview(workspaceId, request.command());
        OffsetDateTime expiresAt = OffsetDateTime.now().plusMinutes(10);
        UUID id = UUID.randomUUID();
        mapper.insert(new AgentCandidateMapper.CandidateInsert(id, workspaceId, commandType, request.idempotencyKey(), payload, "", expiresAt));
        return new CatalogMutationCandidateView(id, READY, preview, expiresAt, null);
    }

    @Transactional
    public CatalogMutationCandidateView execute(UUID workspaceId, UUID candidateId) {
        AgentCandidateMapper.CandidateRow candidate = mapper.find(workspaceId, candidateId);
        if (candidate == null || !candidate.commandType().startsWith(COMMAND_TYPE_PREFIX)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "AGENT_CANDIDATE_NOT_FOUND", "目录维护候选不存在", Map.of());
        }
        approvals.require(candidate);
        CatalogMutationCommand command = decode(candidate.commandPayload());
        CatalogMutationCandidatePreview preview = preview(workspaceId, command);
        if (EXECUTED.equals(candidate.status())) {
            return new CatalogMutationCandidateView(candidate.id(), EXECUTED, preview, candidate.expiresAt(), candidate.executedEntityId());
        }
        if (!READY.equals(candidate.status()) || !candidate.expiresAt().isAfter(OffsetDateTime.now())) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_NOT_EXECUTABLE", "目录维护候选已过期或状态已变化，请重新生成", Map.of());
        }
        if (mapper.markExecuting(workspaceId, candidateId) == 0) {
            throw new ApiException(HttpStatus.CONFLICT, "AGENT_CANDIDATE_STATUS_CHANGED", "目录维护候选状态已变化，请刷新后重试", Map.of());
        }
        UUID entityId = executeCommand(workspaceId, command);
        if (mapper.markCatalogExecuted(workspaceId, candidateId, entityId) != 1) {
            throw new IllegalStateException("目录维护执行回执保存失败");
        }
        return new CatalogMutationCandidateView(candidate.id(), EXECUTED, preview, candidate.expiresAt(), entityId);
    }

    private UUID executeCommand(UUID workspaceId, CatalogMutationCommand command) {
        return switch (command.type()) {
            case CREATE_STUDENT -> workbenchService.createStudent(workspaceId,
                    new CreateStudentRequest(command.displayName(), command.grade(), command.disambiguationNote())).id();
            case UPDATE_STUDENT -> workbenchService.updateStudent(workspaceId, command.targetId(),
                    new UpdateStudentRequest(command.displayName(), command.grade(), command.disambiguationNote(), command.status())).id();
            case CREATE_SUBJECT -> workbenchService.createSubject(workspaceId, new CreateSubjectRequest(command.subjectName())).id();
            case UPDATE_SUBJECT -> workbenchService.updateSubject(workspaceId, command.targetId(),
                    new UpdateSubjectRequest(command.subjectName(), command.status())).id();
        };
    }

    private CatalogMutationCandidatePreview preview(UUID workspaceId, CatalogMutationCommand command) {
        BootstrapResponse bootstrap = workbenchService.getBootstrap(workspaceId);
        return switch (command.type()) {
            case CREATE_STUDENT -> new CatalogMutationCandidatePreview(command.type(), "学生", null,
                    studentDisplay(command.displayName(), command.grade(), command.disambiguationNote()), null, "ACTIVE");
            case UPDATE_STUDENT -> {
                StudentView current = bootstrap.students().stream().filter(item -> item.id().equals(command.targetId())).findFirst()
                        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "STUDENT_NOT_FOUND", "学生不存在", Map.of()));
                yield new CatalogMutationCandidatePreview(command.type(), "学生", studentDisplay(current.displayName(), current.grade(), current.disambiguationNote()),
                        studentDisplay(command.displayName(), command.grade(), command.disambiguationNote()), current.status(), command.status().name());
            }
            case CREATE_SUBJECT -> new CatalogMutationCandidatePreview(command.type(), "科目", null, command.subjectName(), null, "ACTIVE");
            case UPDATE_SUBJECT -> {
                SubjectView current = bootstrap.subjects().stream().filter(item -> item.id().equals(command.targetId())).findFirst()
                        .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "SUBJECT_NOT_FOUND", "科目不存在", Map.of()));
                yield new CatalogMutationCandidatePreview(command.type(), "科目", current.name(), command.subjectName(), current.status(), command.status().name());
            }
        };
    }

    private void validateCommand(CatalogMutationCommand command) {
        boolean student = command.type() == CatalogMutationType.CREATE_STUDENT || command.type() == CatalogMutationType.UPDATE_STUDENT;
        boolean updating = command.type() == CatalogMutationType.UPDATE_STUDENT || command.type() == CatalogMutationType.UPDATE_SUBJECT;
        if (student && blank(command.displayName()) || !student && blank(command.subjectName()) || updating && command.targetId() == null || updating && command.status() == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_CATALOG_CANDIDATE", "目录维护候选缺少必要信息，请补充后重试", Map.of());
        }
    }

    private String commandType(CatalogMutationType type) {
        return COMMAND_TYPE_PREFIX + type.name();
    }

    private String encode(CatalogMutationCommand command) {
        return String.join("|", command.type().name(), nullableUuid(command.targetId()), encodeText(command.displayName()),
                encodeText(command.disambiguationNote()), encodeText(command.subjectName()),
                command.status() == null ? "" : command.status().name(), encodeText(command.grade()));
    }

    private CatalogMutationCommand decode(String payload) {
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 6 && parts.length != 7) throw new IllegalStateException("目录维护候选数据无法解析");
        String grade = parts.length == 7 ? decodeText(parts[6]) : null;
        return new CatalogMutationCommand(CatalogMutationType.valueOf(parts[0]), parts[1].isBlank() ? null : UUID.fromString(parts[1]),
                decodeText(parts[2]), grade, decodeText(parts[3]), decodeText(parts[4]), parts[5].isBlank() ? null : CatalogStatus.valueOf(parts[5]));
    }

    private String nullableUuid(UUID value) { return value == null ? "" : value.toString(); }
    private String encodeText(String value) { return value == null ? "" : Base64.getUrlEncoder().encodeToString(value.getBytes(StandardCharsets.UTF_8)); }
    private String decodeText(String value) { return value.isBlank() ? null : new String(Base64.getUrlDecoder().decode(value), StandardCharsets.UTF_8); }
    private boolean blank(String value) { return value == null || value.isBlank(); }
    private String studentDisplay(String name, String grade, String note) {
        String meta = blank(grade) ? (blank(note) ? "" : note) : (blank(note) ? grade : grade + " · " + note);
        return meta.isEmpty() ? name : name + "（" + meta + "）";
    }
}
