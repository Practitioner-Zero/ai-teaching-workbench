package com.example.teachingworkbench.workspace.api;

import com.example.teachingworkbench.shared.api.ApiException;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.UUID;
import com.example.teachingworkbench.auth.config.AuthenticationFilter;
import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import jakarta.servlet.http.HttpServletRequest;

@RestController
@RequestMapping("/api/workspaces")
@Validated
public class WorkbenchController {
    private final WorkbenchService service;

    public WorkbenchController(WorkbenchService service) {
        this.service = service;
    }

    @PostMapping("/bootstrap")
    public WorkbenchApiModels.BootstrapResponse bootstrap(
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody WorkbenchApiModels.BootstrapRequest request,
            HttpServletRequest httpRequest) {
        AppUserEntity user = (AppUserEntity) httpRequest.getAttribute(AuthenticationFilter.USER_ATTRIBUTE);
        return service.bootstrap(idempotencyKey, request, user == null ? null : user.getId());
    }

    @GetMapping("/{workspaceId}/bootstrap")
    public WorkbenchApiModels.BootstrapResponse getBootstrap(@PathVariable UUID workspaceId) {
        return service.getBootstrap(workspaceId);
    }

    @GetMapping("/{workspaceId}/compensation-rules")
    public WorkbenchApiModels.CompensationRulesResponse compensationRules(@PathVariable UUID workspaceId) {
        return service.listCompensationRules(workspaceId);
    }

    @PostMapping("/{workspaceId}/compensation-rules")
    public WorkbenchApiModels.CompensationRuleView createCompensationRule(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody WorkbenchApiModels.CompensationRuleRequest request) {
        return service.createCompensationRule(workspaceId, request);
    }

    @PostMapping("/{workspaceId}/students")
    public WorkbenchApiModels.StudentView createStudent(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody WorkbenchApiModels.CreateStudentRequest request) {
        return service.createStudent(workspaceId, request);
    }

    @PatchMapping("/{workspaceId}/students/{studentId}")
    public WorkbenchApiModels.StudentView updateStudent(
            @PathVariable UUID workspaceId,
            @PathVariable UUID studentId,
            @Valid @RequestBody WorkbenchApiModels.UpdateStudentRequest request) {
        return service.updateStudent(workspaceId, studentId, request);
    }

    @PostMapping("/{workspaceId}/subjects")
    public WorkbenchApiModels.SubjectView createSubject(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody WorkbenchApiModels.CreateSubjectRequest request) {
        return service.createSubject(workspaceId, request);
    }

    @PatchMapping("/{workspaceId}/subjects/{subjectId}")
    public WorkbenchApiModels.SubjectView updateSubject(
            @PathVariable UUID workspaceId,
            @PathVariable UUID subjectId,
            @Valid @RequestBody WorkbenchApiModels.UpdateSubjectRequest request) {
        return service.updateSubject(workspaceId, subjectId, request);
    }

    @GetMapping("/{workspaceId}/lesson-groups")
    public java.util.List<WorkbenchApiModels.LessonGroupView> lessonGroups(@PathVariable UUID workspaceId) {
        return service.listLessonGroups(workspaceId);
    }

    @PostMapping("/{workspaceId}/lesson-groups")
    public WorkbenchApiModels.LessonGroupView createLessonGroup(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody WorkbenchApiModels.CreateLessonGroupRequest request) {
        return service.createLessonGroup(workspaceId, request);
    }

    @PatchMapping("/{workspaceId}/lesson-groups/{groupId}")
    public WorkbenchApiModels.LessonGroupView updateLessonGroup(
            @PathVariable UUID workspaceId,
            @PathVariable UUID groupId,
            @Valid @RequestBody WorkbenchApiModels.UpdateLessonGroupRequest request) {
        return service.updateLessonGroup(workspaceId, groupId, request);
    }

    @PostMapping("/{workspaceId}/lesson-groups/{groupId}/archive")
    public WorkbenchApiModels.LessonGroupView archiveLessonGroup(
            @PathVariable UUID workspaceId,
            @PathVariable UUID groupId) {
        return service.archiveLessonGroup(workspaceId, groupId);
    }

    @GetMapping("/{workspaceId}/lessons")
    public java.util.List<WorkbenchApiModels.LessonView> lessons(
            @PathVariable UUID workspaceId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) OffsetDateTime to) {
        return service.listLessons(workspaceId, from, to);
    }

    @PostMapping("/{workspaceId}/lessons")
    public WorkbenchApiModels.LessonView createLesson(
            @PathVariable UUID workspaceId,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody WorkbenchApiModels.CreateLessonRequest request) {
        return service.createLesson(workspaceId, idempotencyKey, request);
    }

    @PatchMapping("/{workspaceId}/lessons/{lessonId}")
    public WorkbenchApiModels.LessonView updateLesson(
            @PathVariable UUID workspaceId,
            @PathVariable UUID lessonId,
            @Valid @RequestBody WorkbenchApiModels.UpdateLessonRequest request) {
        return service.updateLesson(workspaceId, lessonId, request);
    }

    @PostMapping("/{workspaceId}/lessons/{lessonId}/cancel")
    public WorkbenchApiModels.LessonView cancelLesson(
            @PathVariable UUID workspaceId,
            @PathVariable UUID lessonId,
            @Valid @RequestBody WorkbenchApiModels.CancelLessonRequest request) {
        return service.cancelLesson(workspaceId, lessonId, request);
    }

    @PostMapping("/{workspaceId}/recurring-schedules/preview")
    public WorkbenchApiModels.RecurringSchedulePreview previewRecurringSchedule(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody WorkbenchApiModels.RecurringScheduleRequest request) {
        return service.previewRecurringSchedule(workspaceId, request);
    }

    @PostMapping("/{workspaceId}/recurring-schedules")
    public WorkbenchApiModels.RecurringScheduleResponse createRecurringSchedule(
            @PathVariable UUID workspaceId,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody WorkbenchApiModels.RecurringScheduleRequest request) {
        return service.createRecurringSchedule(workspaceId, idempotencyKey, request);
    }

    @PostMapping("/{workspaceId}/recurring-schedules/{recurringScheduleId}/end")
    public WorkbenchApiModels.EndRecurringScheduleResponse endRecurringSchedule(
            @PathVariable UUID workspaceId,
            @PathVariable UUID recurringScheduleId,
            @Valid @RequestBody WorkbenchApiModels.EndRecurringScheduleRequest request) {
        return service.endRecurringSchedule(workspaceId, recurringScheduleId, request);
    }

    @PostMapping("/{workspaceId}/lessons/{lessonId}/confirmation")
    public WorkbenchApiModels.ConfirmationResponse confirmLesson(
            @PathVariable UUID workspaceId,
            @PathVariable UUID lessonId,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody WorkbenchApiModels.ConfirmLessonRequest request) {
        return service.confirmLesson(workspaceId, lessonId, idempotencyKey, request);
    }

    @PostMapping("/{workspaceId}/lessons/batch-confirmation/preview")
    public WorkbenchApiModels.BatchConfirmationPreviewResponse previewBatchConfirmation(
            @PathVariable UUID workspaceId,
            @Valid @RequestBody WorkbenchApiModels.BatchConfirmLessonsRequest request) {
        return service.previewBatchConfirmation(workspaceId, request);
    }

    @PostMapping("/{workspaceId}/lessons/batch-confirmation")
    public WorkbenchApiModels.BatchConfirmationResponse confirmBatchLessons(
            @PathVariable UUID workspaceId,
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @Valid @RequestBody WorkbenchApiModels.BatchConfirmLessonsRequest request) {
        return service.confirmBatchLessons(workspaceId, idempotencyKey, request);
    }

    @GetMapping("/{workspaceId}/salary-months/{month}")
    public WorkbenchApiModels.SalaryMonthResponse salaryMonth(
            @PathVariable UUID workspaceId,
            @PathVariable String month) {
        try {
            return service.getSalaryMonth(workspaceId, YearMonth.parse(month));
        } catch (DateTimeParseException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_MONTH", "月份必须使用 yyyy-MM 格式",
                    Map.of("month", month));
        }
    }

    @PostMapping("/{workspaceId}/salary-months/{month}/base-salary-confirmation")
    public WorkbenchApiModels.SalaryMonthResponse confirmBaseSalary(
            @PathVariable UUID workspaceId,
            @PathVariable String month,
            @Valid @RequestBody WorkbenchApiModels.ConfirmBaseSalaryRequest request) {
        try {
            return service.confirmBaseSalary(workspaceId, YearMonth.parse(month), request);
        } catch (DateTimeParseException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_MONTH", "月份必须使用 yyyy-MM 格式",
                    Map.of("month", month));
        }
    }

    @PostMapping("/{workspaceId}/salary-months/{month}/performance-pay-adjustment")
    public WorkbenchApiModels.SalaryMonthResponse adjustPerformancePay(
            @PathVariable UUID workspaceId,
            @PathVariable String month,
            @Valid @RequestBody WorkbenchApiModels.AdjustPerformancePayRequest request) {
        try {
            return service.adjustPerformancePay(workspaceId, YearMonth.parse(month), request);
        } catch (DateTimeParseException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_MONTH", "月份必须使用 yyyy-MM 格式",
                    Map.of("month", month));
        }
    }

    @PostMapping("/{workspaceId}/salary-months/{month}/work-hour-adjustment")
    public WorkbenchApiModels.SalaryMonthResponse adjustWorkHour(
            @PathVariable UUID workspaceId,
            @PathVariable String month,
            @Valid @RequestBody WorkbenchApiModels.AdjustWorkHourRequest request) {
        try {
            return service.adjustWorkHour(workspaceId, YearMonth.parse(month), request);
        } catch (DateTimeParseException exception) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_MONTH", "月份必须使用 yyyy-MM 格式",
                    Map.of("month", month));
        }
    }

    @GetMapping("/{workspaceId}/dashboard")
    public WorkbenchApiModels.DashboardResponse dashboard(
            @PathVariable UUID workspaceId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.getDashboard(workspaceId, date);
    }
}
