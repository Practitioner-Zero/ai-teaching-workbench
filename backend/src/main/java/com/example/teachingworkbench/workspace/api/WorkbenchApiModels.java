package com.example.teachingworkbench.workspace.api;

import com.example.teachingworkbench.compensation.domain.BottomSalaryStrategy;
import com.example.teachingworkbench.compensation.domain.DurationBasis;
import com.example.teachingworkbench.compensation.domain.HeadcountBasis;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.compensation.domain.LessonType;
import com.example.teachingworkbench.compensation.domain.ThresholdStrategy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.util.List;
import java.util.UUID;

public final class WorkbenchApiModels {
    private WorkbenchApiModels() {
    }

    public record BootstrapRequest(
            @NotBlank @Size(max = 100) String teacherExternalId,
            @NotBlank @Size(max = 64) String timezone,
            @Min(1) @Max(7) short weekStartsOn,
            @NotEmpty List<@Valid StudentSeedRequest> students,
            @NotEmpty List<@Valid SubjectSeedRequest> subjects,
            @NotNull @Valid CompensationRuleRequest compensationRule) {
    }

    public record StudentSeedRequest(
            @NotBlank @Size(max = 100) String displayName,
            @Size(max = 32) String grade,
            @Size(max = 255) String disambiguationNote) {
        public StudentSeedRequest(String displayName, String disambiguationNote) {
            this(displayName, null, disambiguationNote);
        }
    }

    public record SubjectSeedRequest(@NotBlank @Size(max = 100) String name) {
    }

    public enum CatalogStatus {
        ACTIVE,
        INACTIVE
    }

    public enum LessonGroupStatus {
        ACTIVE,
        ARCHIVED
    }

    public record CreateStudentRequest(
            @NotBlank @Size(max = 100) String displayName,
            @Size(max = 32) String grade,
            @Size(max = 255) String disambiguationNote) {
        public CreateStudentRequest(String displayName, String disambiguationNote) {
            this(displayName, null, disambiguationNote);
        }
    }

    public record UpdateStudentRequest(
            @NotBlank @Size(max = 100) String displayName,
            @Size(max = 32) String grade,
            @Size(max = 255) String disambiguationNote,
            @NotNull CatalogStatus status) {
        public UpdateStudentRequest(String displayName, String disambiguationNote, CatalogStatus status) {
            this(displayName, null, disambiguationNote, status);
        }
    }

    public record CreateSubjectRequest(@NotBlank @Size(max = 100) String name) {
    }

    public record UpdateSubjectRequest(
            @NotBlank @Size(max = 100) String name,
            @NotNull CatalogStatus status) {
    }

    public record CreateLessonGroupRequest(
            @NotBlank @Size(max = 100) String name,
            @NotEmpty List<@NotNull UUID> studentIds) {
    }

    public record UpdateLessonGroupRequest(
            @NotBlank @Size(max = 100) String name,
            @NotEmpty List<@NotNull UUID> studentIds,
            @NotNull LessonGroupStatus status) {
    }

    public record CompensationRuleRequest(
            @NotNull LocalDate effectiveFrom,
            @PositiveOrZero long monthlyBaseSalaryFen,
            @PositiveOrZero int monthlyObligationMinutes,
            @NotNull BottomSalaryStrategy bottomSalaryStrategy,
            @PositiveOrZero long shortfallDeductionPerHourFen,
            @NotNull DurationBasis durationBasis,
            @NotNull ThresholdStrategy thresholdStrategy,
            @NotNull HeadcountBasis headcountBasis,
            @PositiveOrZero long oneToOneHourlyRateFen,
            List<@Valid GroupRateBandRequest> groupRateBands,
            List<@Valid OutcomePolicyRequest> outcomePolicies) {
    }

    public record GroupRateBandRequest(
            @Positive int minHeadcount,
            @Positive int maxHeadcount,
            @PositiveOrZero long hourlyRateFen) {
    }

    public record OutcomePolicyRequest(
            @NotNull LessonOutcome outcomeCode,
            boolean countsTowardObligation,
            boolean eligibleForPerformance) {
    }

    public record CreateLessonRequest(
            @NotNull UUID subjectId,
            @NotNull LessonType lessonType,
            @NotEmpty List<@NotNull UUID> participantIds,
            @NotNull OffsetDateTime plannedStartAt,
            @Positive int plannedDurationMinutes) {
    }

    public record LessonSchedulePreview(
            SubjectRef subject,
            LessonType lessonType,
            List<StudentRef> participants,
            OffsetDateTime plannedStartAt,
            int plannedDurationMinutes) {
    }

    public record UpdateLessonRequest(
            @PositiveOrZero long expectedVersion,
            @NotNull UUID subjectId,
            @NotNull LessonType lessonType,
            @NotEmpty List<@NotNull UUID> participantIds,
            @NotNull OffsetDateTime plannedStartAt,
            @Positive int plannedDurationMinutes) {
    }

    public record CancelLessonRequest(
            @PositiveOrZero long expectedVersion,
            @NotBlank @Size(max = 500) String reason) {
    }

    public record RecurringScheduleRequest(
            @NotNull UUID subjectId,
            @NotNull LessonType lessonType,
            @NotEmpty List<@NotNull UUID> participantIds,
            @NotNull LocalDate effectiveFrom,
            @NotNull LocalDate effectiveUntil,
            @NotNull LocalTime plannedStartTime,
            @Positive int plannedDurationMinutes,
            @NotEmpty List<@Min(1) @Max(7) Integer> weekdays) {
    }

    public record EndRecurringScheduleRequest(@NotNull LocalDate effectiveUntil) {
    }

    public record ConfirmLessonRequest(
            @PositiveOrZero long expectedVersion,
            @NotNull LessonOutcome outcomeCode,
            OffsetDateTime actualStartAt,
            @PositiveOrZero int actualDurationMinutes,
            List<@NotNull UUID> actualAttendeeStudentIds,
            @PositiveOrZero int teacherConfirmedHeadcount,
            @Size(max = 500) String note) {
    }

    public record BatchConfirmLessonItem(
            @NotNull UUID lessonId,
            @NotNull @Valid ConfirmLessonRequest command) {
    }

    public record BatchConfirmLessonsRequest(
            @NotEmpty @Size(max = 50) List<@Valid BatchConfirmLessonItem> items) {
    }

    public record BatchConfirmationPreview(
            UUID lessonId,
            ConfirmationPreview preview) {
    }

    public record BatchConfirmationPreviewResponse(
            List<BatchConfirmationPreview> items) {
    }

    public record BatchConfirmationResponse(
            List<ConfirmationResponse> confirmations) {
    }

    public record ConfirmBaseSalaryRequest(
            @PositiveOrZero long confirmedBaseSalaryFen,
            @PositiveOrZero long expectedVersion,
            @Size(max = 500) String note) {
    }

    public record AdjustPerformancePayRequest(
            @NotNull UUID performancePayId,
            @PositiveOrZero long expectedSalaryMonthVersion,
            @PositiveOrZero long adjustedAmountFen,
            @NotBlank @Size(max = 500) String reason) {
    }

    public record AdjustWorkHourRequest(
            @NotNull UUID workHourRecordId,
            @PositiveOrZero long expectedSalaryMonthVersion,
            @PositiveOrZero int adjustedCountedMinutes,
            @NotBlank @Size(max = 500) String reason) {
    }

    public record BootstrapResponse(
            WorkspaceView workspace,
            List<StudentView> students,
            List<SubjectView> subjects,
            CompensationRuleView compensationRule) {
    }

    public record WorkspaceView(UUID id, String teacherExternalId, String timezone, short weekStartsOn) {
    }

    public record StudentView(UUID id, String displayName, String grade, String disambiguationNote, String status) {
    }

    public record SubjectView(UUID id, String name, String status) {
    }

    public record LessonGroupView(UUID id, String name, String status, List<StudentView> students) {
    }

    public record CompensationRuleView(
            UUID id,
            int versionNumber,
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            String status,
            long monthlyBaseSalaryFen,
            int monthlyObligationMinutes,
            BottomSalaryStrategy bottomSalaryStrategy,
            long shortfallDeductionPerHourFen,
            DurationBasis durationBasis,
            ThresholdStrategy thresholdStrategy,
            HeadcountBasis headcountBasis,
            long oneToOneHourlyRateFen,
            List<GroupRateBandView> groupRateBands,
            List<OutcomePolicyView> outcomePolicies) {
    }

    public record CompensationRulesResponse(List<CompensationRuleView> versions) {
    }

    public record GroupRateBandView(int minHeadcount, int maxHeadcount, long hourlyRateFen) {
    }

    public record OutcomePolicyView(
            LessonOutcome outcomeCode,
            boolean countsTowardObligation,
            boolean eligibleForPerformance) {
    }

    public record LessonView(
            UUID id,
            UUID recurringScheduleId,
            SubjectRef subject,
            LessonType lessonType,
            List<StudentRef> participants,
            OffsetDateTime plannedStartAt,
            int plannedDurationMinutes,
            String status,
            String source,
            long version) {
    }

    public record RecurringSchedulePreview(
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            List<Integer> weekdays,
            int occurrenceCount,
            List<RecurringOccurrenceView> occurrences,
            List<RecurringConflictView> conflicts) {
    }

    public record RecurringOccurrenceView(
            OffsetDateTime plannedStartAt,
            int plannedDurationMinutes) {
    }

    public record RecurringConflictView(
            OffsetDateTime plannedStartAt,
            UUID conflictingLessonId,
            OffsetDateTime conflictingLessonStartAt) {
    }

    public record RecurringScheduleResponse(
            UUID recurringScheduleId,
            int createdLessonCount,
            List<LessonView> lessons) {
    }

    public record EndRecurringScheduleResponse(
            UUID recurringScheduleId,
            LocalDate effectiveUntil,
            int cancelledLessonCount,
            String status) {
    }

    public record SubjectRef(UUID id, String name) {
    }

    public record StudentRef(UUID id, String displayName) {
    }

    public record ConfirmationResponse(
            LessonView lesson,
            ConfirmationView confirmation,
            WorkHourRecordView workHourRecord,
            PerformancePayView performancePay,
            MonthSummary monthSummary) {
    }

    public record ConfirmationPreview(
            LessonView lesson,
            LessonOutcome outcomeCode,
            int actualDurationMinutes,
            List<UUID> actualAttendeeStudentIds,
            int teacherConfirmedHeadcount,
            int countedMinutes,
            int obligationMinutes,
            int performanceMinutes,
            PerformancePayView performancePay) {
    }

    public record ConfirmationView(
            UUID id,
            LessonOutcome outcomeCode,
            OffsetDateTime actualStartAt,
            int actualDurationMinutes,
            List<UUID> actualAttendeeStudentIds,
            int actualAttendanceHeadcount,
            int teacherConfirmedHeadcount,
            String note,
            OffsetDateTime createdAt) {
    }

    public record WorkHourRecordView(
            UUID id,
            OffsetDateTime accountingOccurredAt,
            YearMonth salaryMonth,
            int plannedMinutes,
            int actualMinutes,
            int countedMinutes,
            int obligationMinutes,
            int performanceMinutes,
            String status) {
    }

    public record PerformancePayView(
            UUID id,
            String calculationStatus,
            int billableHeadcount,
            int performanceMinutes,
            Long hourlyRateFen,
            Long amountFen,
            String blockReason,
            String status) {
    }

    public record MonthSummary(
            YearMonth month,
            long configuredBaseSalaryFen,
            long baseSalaryCandidateFen,
            Long confirmedBaseSalaryFen,
            String baseSalaryStatus,
            int obligationTargetMinutes,
            int confirmedEffectiveMinutes,
            int obligationMinutes,
            int remainingObligationMinutes,
            int performanceMinutes,
            long performancePayFen,
            Long estimatedTotalFen,
            long version) {
    }

    public record SalaryMonthResponse(MonthSummary summary, List<SalaryMonthLessonDetail> details) {
    }

    public record SalaryMonthLessonDetail(
            LessonView lesson,
            WorkHourRecordView workHourRecord,
            PerformancePayView performancePay) {
    }

    public record DashboardResponse(
            LocalDate date,
            String timezone,
            List<LessonView> lessons,
            DashboardCounts counts,
            TodaySummary todaySummary,
            MonthSummary monthSummary) {
    }

    public record DashboardCounts(
            int scheduled,
            int confirmed,
            int cancelled,
            int pendingConfirmation) {
    }

    public record TodaySummary(
            int plannedLessonCount,
            int confirmedLessonCount,
            int actualTeachingMinutes,
            int studentAttendanceCount,
            long performancePayFen) {
    }
}
