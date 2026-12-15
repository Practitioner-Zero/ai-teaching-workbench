package com.example.teachingworkbench.workspace.persistence;

import com.example.teachingworkbench.compensation.domain.BottomSalaryStrategy;
import com.example.teachingworkbench.compensation.domain.DurationBasis;
import com.example.teachingworkbench.compensation.domain.HeadcountBasis;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.compensation.domain.LessonType;
import com.example.teachingworkbench.compensation.domain.ThresholdStrategy;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.GroupRateBandView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.OutcomePolicyView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.PerformancePayView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentRef;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.StudentView;
import com.example.teachingworkbench.workspace.api.WorkbenchApiModels.SubjectView;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

@Mapper
public interface WorkbenchReadMapper {
    @Select("SELECT student_id FROM lesson_group_member WHERE lesson_group_id = #{groupId} ORDER BY student_id")
    List<UUID> findLessonGroupMemberIds(@Param("groupId") UUID groupId);

    @Select("""
            SELECT lg.id AS group_id, lg.name AS group_name, lg.status AS group_status,
                   s.id AS student_id, s.display_name, s.grade, s.disambiguation_note, s.status AS student_status
            FROM lesson_group lg
            LEFT JOIN lesson_group_member lgm ON lgm.lesson_group_id = lg.id
            LEFT JOIN student s ON s.id = lgm.student_id
            WHERE lg.workspace_id = #{workspaceId}
            ORDER BY lg.created_at, lg.id, s.display_name, s.id
            """)
    List<LessonGroupRow> findLessonGroups(@Param("workspaceId") UUID workspaceId);
    @Select("""
            SELECT id, display_name, grade, disambiguation_note, status
            FROM student WHERE workspace_id = #{workspaceId} ORDER BY created_at, id
            """)
    List<StudentView> findStudents(@Param("workspaceId") UUID workspaceId);

    @Select("""
            SELECT id, name, status FROM subject
            WHERE workspace_id = #{workspaceId} ORDER BY created_at, id
            """)
    List<SubjectView> findSubjects(@Param("workspaceId") UUID workspaceId);

    @Select("""
            SELECT id FROM lesson_session
            WHERE workspace_id = #{workspaceId} AND planned_start_at >= #{from} AND planned_start_at < #{to}
            ORDER BY planned_start_at, id
            """)
    List<UUID> findLessonIds(
            @Param("workspaceId") UUID workspaceId,
            @Param("from") OffsetDateTime from,
            @Param("to") OffsetDateTime to);

    @Select("""
            SELECT id AS confirmation_id, lesson_id FROM lesson_confirmation
            WHERE workspace_id = #{workspaceId} AND idempotency_key = #{idempotencyKey}
            """)
    ConfirmationIdentityRow findConfirmationIdentity(
            @Param("workspaceId") UUID workspaceId,
            @Param("idempotencyKey") String idempotencyKey);

    @Select("""
            SELECT id FROM work_hour_record
            WHERE workspace_id = #{workspaceId} AND salary_month = #{salaryMonth} AND status = 'ACTIVE'
            ORDER BY accounting_occurred_at, lesson_id
            """)
    List<UUID> findWorkHourIds(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            <script>
            SELECT id, planned_start_at, planned_duration_minutes
            FROM lesson_session
            WHERE workspace_id = #{workspaceId} AND status &lt;&gt; #{excludedStatus}
            <if test="excludedLessonId != null">AND id &lt;&gt; #{excludedLessonId}</if>
            </script>
            """)
    List<LessonTimeRangeRow> findScheduleRanges(
            @Param("workspaceId") UUID workspaceId,
            @Param("excludedStatus") String excludedStatus,
            @Param("excludedLessonId") UUID excludedLessonId);

    @Select("""
            SELECT id FROM recurring_schedule
            WHERE workspace_id = #{workspaceId} AND idempotency_key = #{idempotencyKey}
            """)
    UUID findRecurringScheduleId(
            @Param("workspaceId") UUID workspaceId,
            @Param("idempotencyKey") String idempotencyKey);

    @Select("""
            SELECT id FROM lesson_session
            WHERE recurring_schedule_id = #{recurringScheduleId}
            ORDER BY planned_start_at, id
            """)
    List<UUID> findLessonIdsByRecurringSchedule(@Param("recurringScheduleId") UUID recurringScheduleId);

    @Select("""
            SELECT id, lesson_type, planned_start_at, planned_duration_minutes, status, version
            FROM lesson_session WHERE id = #{lessonId} AND workspace_id = #{workspaceId}
            """)
    LessonRow findLessonRow(
            @Param("workspaceId") UUID workspaceId,
            @Param("lessonId") UUID lessonId);

    @Select("""
            SELECT lesson_id, accounting_occurred_at, obligation_minutes
            FROM work_hour_record
            WHERE workspace_id = #{workspaceId} AND salary_month = #{salaryMonth} AND status = 'ACTIVE'
            """)
    List<OrderedWorkHourRow> findOrderedWorkHours(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            SELECT w.id AS work_hour_id, w.lesson_id, w.rule_version_id, w.accounting_occurred_at,
                   w.counted_minutes, c.outcome_code, c.actual_duration_minutes, c.planned_headcount,
                   c.actual_attendance_headcount, c.teacher_confirmed_headcount, l.lesson_type
            FROM work_hour_record w JOIN lesson_confirmation c ON c.id = w.confirmation_id
            JOIN lesson_session l ON l.id = w.lesson_id
            WHERE w.workspace_id = #{workspaceId} AND w.salary_month = #{salaryMonth} AND w.status = 'ACTIVE'
            ORDER BY w.accounting_occurred_at, w.lesson_id
            """)
    List<RecalculationInputRow> findRecalculationInputs(
            @Param("workspaceId") UUID workspaceId, @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            SELECT COALESCE(SUM(minute_delta), 0) FROM accounting_adjustment
            WHERE workspace_id = #{workspaceId} AND target_type = 'WORK_HOUR_RECORD'
              AND target_id = #{workHourId} AND status = 'ACTIVE'
            """)
    int sumWorkHourMinuteAdjustments(@Param("workspaceId") UUID workspaceId, @Param("workHourId") UUID workHourId);

    @Select("""
            SELECT id, version_number, effective_from, effective_until, status,
                   monthly_base_salary_fen, monthly_obligation_minutes,
                   bottom_salary_strategy, shortfall_deduction_per_hour_fen,
                   duration_basis, threshold_strategy, headcount_basis,
                   one_to_one_hourly_rate_fen
            FROM compensation_rule_version
            WHERE workspace_id = #{workspaceId} AND status = 'ACTIVE' AND effective_from <= #{date}
              AND (effective_until IS NULL OR effective_until >= #{date})
            ORDER BY effective_from DESC, version_number DESC
            """)
    List<RuleRow> findEffectiveRules(
            @Param("workspaceId") UUID workspaceId,
            @Param("date") LocalDate date);

    @Select("SELECT id FROM salary_month WHERE workspace_id = #{workspaceId} AND salary_month = #{salaryMonth}")
    UUID findSalaryMonthId(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            SELECT id, configured_base_salary_fen, base_salary_candidate_fen,
                   confirmed_base_salary_fen, obligation_target_minutes, status, version
            FROM salary_month WHERE workspace_id = #{workspaceId} AND salary_month = #{salaryMonth}
            """)
    SalaryMonthRow findSalaryMonth(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            SELECT COUNT(*) FROM accounting_adjustment
            WHERE workspace_id = #{workspaceId} AND target_type = 'SALARY_MONTH_BASE_SALARY'
              AND target_id = #{salaryMonthId} AND status = 'ACTIVE'
            """)
    long countBaseSalaryAdjustments(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonthId") UUID salaryMonthId);

    @Select("""
            SELECT COUNT(*) FROM accounting_adjustment a
            WHERE a.workspace_id = #{workspaceId} AND a.target_type = 'PERFORMANCE_PAY_ENTRY'
              AND a.status = 'ACTIVE'
              AND EXISTS (
                  SELECT 1 FROM performance_pay_entry p
                  JOIN work_hour_record w ON w.id = p.work_hour_record_id
                  WHERE p.id = a.target_id AND w.workspace_id = #{workspaceId}
                    AND w.salary_month = #{salaryMonth}
              )
            """)
    long countPerformancePayAdjustments(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            SELECT p.id,
                   CASE WHEN p.amount_fen IS NULL THEN NULL ELSE p.amount_fen + COALESCE(a.amount_delta_fen, 0) END AS amount_fen,
                   p.calculation_status, w.salary_month
            FROM performance_pay_entry p
            JOIN work_hour_record w ON w.id = p.work_hour_record_id
            LEFT JOIN (
                SELECT target_id, SUM(amount_delta_fen) AS amount_delta_fen
                FROM accounting_adjustment
                WHERE workspace_id = #{workspaceId} AND target_type = 'PERFORMANCE_PAY_ENTRY' AND status = 'ACTIVE'
                GROUP BY target_id
            ) a ON a.target_id = p.id
            WHERE p.id = #{performancePayId} AND p.workspace_id = #{workspaceId} AND p.status = 'ACTIVE'
            """)
    PerformancePayTargetRow findPerformancePayTarget(
            @Param("workspaceId") UUID workspaceId,
            @Param("performancePayId") UUID performancePayId);

    @Select("""
            SELECT COALESCE(SUM(COALESCE(r.effective_counted_minutes, w.counted_minutes)), 0) AS confirmed_effective_minutes,
                   COALESCE(SUM(COALESCE(r.effective_obligation_minutes, w.obligation_minutes)), 0) AS obligation_minutes,
                   COALESCE(SUM(COALESCE(r.effective_performance_minutes, w.performance_minutes)), 0) AS performance_minutes,
                   COALESCE(SUM(CASE WHEN p.calculation_status = 'CALCULATED'
                                    THEN COALESCE(r.recalculated_performance_pay_fen, p.amount_fen) + COALESCE(a.amount_delta_fen, 0) ELSE 0 END), 0) AS performance_pay_fen
            FROM work_hour_record w
            LEFT JOIN performance_pay_entry p
              ON p.work_hour_record_id = w.id AND p.status = 'ACTIVE'
            LEFT JOIN work_hour_recalculation r ON r.work_hour_record_id = w.id
            LEFT JOIN (
                SELECT target_id, SUM(amount_delta_fen) AS amount_delta_fen
                FROM accounting_adjustment
                WHERE workspace_id = #{workspaceId} AND target_type = 'PERFORMANCE_PAY_ENTRY' AND status = 'ACTIVE'
                GROUP BY target_id
            ) a ON a.target_id = p.id
            WHERE w.workspace_id = #{workspaceId} AND w.salary_month = #{salaryMonth} AND w.status = 'ACTIVE'
            """)
    MonthAggregateRow loadMonthAggregate(
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonth") LocalDate salaryMonth);

    @Select("""
            SELECT COUNT(DISTINCT w.lesson_id) AS confirmed_lessons,
                   COALESCE(SUM(COALESCE(r.effective_counted_minutes, w.counted_minutes)), 0) AS actual_minutes,
                   COALESCE(SUM(c.actual_attendance_headcount), 0) AS attendance_count,
                   COALESCE(SUM(CASE WHEN p.calculation_status = 'CALCULATED'
                                    THEN COALESCE(r.recalculated_performance_pay_fen, p.amount_fen) + COALESCE(a.amount_delta_fen, 0) ELSE 0 END), 0) AS performance_pay_fen
            FROM work_hour_record w
            JOIN lesson_confirmation c ON c.id = w.confirmation_id
            LEFT JOIN work_hour_recalculation r ON r.work_hour_record_id = w.id
            LEFT JOIN performance_pay_entry p
              ON p.work_hour_record_id = w.id AND p.status = 'ACTIVE'
            LEFT JOIN (
                SELECT target_id, SUM(amount_delta_fen) AS amount_delta_fen
                FROM accounting_adjustment
                WHERE workspace_id = #{workspaceId} AND target_type = 'PERFORMANCE_PAY_ENTRY' AND status = 'ACTIVE'
                GROUP BY target_id
            ) a ON a.target_id = p.id
            WHERE w.workspace_id = #{workspaceId} AND w.accounting_occurred_at >= #{from}
              AND w.accounting_occurred_at < #{to} AND w.status = 'ACTIVE'
            """)
    TodayAggregateRow loadTodayAggregate(
            @Param("workspaceId") UUID workspaceId,
            @Param("from") OffsetDateTime from,
            @Param("to") OffsetDateTime to);

    @Select("""
            SELECT l.id, l.recurring_schedule_id, l.subject_id, s.name AS subject_name, l.lesson_type,
                   l.planned_start_at, l.planned_duration_minutes,
                   l.status, l.source, l.version
            FROM lesson_session l JOIN subject s ON s.id = l.subject_id
            WHERE l.id = #{lessonId}
            """)
    LessonViewRow findLesson(@Param("lessonId") UUID lessonId);

    @Select("""
            SELECT s.id, s.display_name FROM lesson_participant lp
            JOIN student s ON s.id = lp.student_id
            WHERE lp.lesson_id = #{lessonId} ORDER BY s.created_at, s.id
            """)
    List<StudentRef> findParticipants(@Param("lessonId") UUID lessonId);

    @Select("SELECT student_id FROM lesson_participant WHERE lesson_id = #{lessonId} ORDER BY student_id")
    List<UUID> findParticipantIds(@Param("lessonId") UUID lessonId);

    @Select("""
            SELECT id, lesson_id, outcome_code, actual_start_at, actual_duration_minutes,
                   actual_attendance_headcount, teacher_confirmed_headcount, note, created_at
            FROM lesson_confirmation WHERE id = #{confirmationId} AND is_current = TRUE AND current_slot = 1
            """)
    ConfirmationRow findConfirmation(@Param("confirmationId") UUID confirmationId);

    @Select("""
            SELECT student_id FROM lesson_confirmation_attendee
            WHERE confirmation_id = #{confirmationId} ORDER BY student_id
            """)
    List<UUID> findConfirmationAttendeeIds(@Param("confirmationId") UUID confirmationId);

    @Select("""
            SELECT w.id, w.accounting_occurred_at, w.salary_month, w.planned_minutes, w.actual_minutes,
                   COALESCE(r.effective_counted_minutes, w.counted_minutes) AS counted_minutes,
                   COALESCE(r.effective_obligation_minutes, w.obligation_minutes) AS obligation_minutes,
                   COALESCE(r.effective_performance_minutes, w.performance_minutes) AS performance_minutes, w.status
            FROM work_hour_record w LEFT JOIN work_hour_recalculation r ON r.work_hour_record_id = w.id
            WHERE w.confirmation_id = #{confirmationId}
            """)
    WorkHourRow findWorkHourByConfirmation(@Param("confirmationId") UUID confirmationId);

    @Select("""
            SELECT w.id, w.accounting_occurred_at, w.salary_month, w.planned_minutes, w.actual_minutes,
                   COALESCE(r.effective_counted_minutes, w.counted_minutes) AS counted_minutes,
                   COALESCE(r.effective_obligation_minutes, w.obligation_minutes) AS obligation_minutes,
                   COALESCE(r.effective_performance_minutes, w.performance_minutes) AS performance_minutes, w.status
            FROM work_hour_record w LEFT JOIN work_hour_recalculation r ON r.work_hour_record_id = w.id
            WHERE w.id = #{workHourId}
            """)
    WorkHourRow findWorkHourById(@Param("workHourId") UUID workHourId);

    @Select("""
            SELECT p.id, p.calculation_status, p.billable_headcount, p.performance_minutes,
                   p.hourly_rate_fen,
                   CASE WHEN p.amount_fen IS NULL THEN NULL ELSE COALESCE(r.recalculated_performance_pay_fen, p.amount_fen) + COALESCE(a.amount_delta_fen, 0) END AS amount_fen,
                   p.block_reason, p.status
            FROM performance_pay_entry p
            LEFT JOIN work_hour_recalculation r ON r.work_hour_record_id = p.work_hour_record_id
            LEFT JOIN (
                SELECT target_id, SUM(amount_delta_fen) AS amount_delta_fen
                FROM accounting_adjustment
                WHERE target_type = 'PERFORMANCE_PAY_ENTRY' AND status = 'ACTIVE'
                GROUP BY target_id
            ) a ON a.target_id = p.id
            WHERE p.work_hour_record_id = #{workHourId}
            """)
    PerformancePayView findPayByWorkHour(@Param("workHourId") UUID workHourId);

    @Select("SELECT workspace_id FROM lesson_session WHERE id = #{lessonId}")
    UUID findWorkspaceIdForLesson(@Param("lessonId") UUID lessonId);

    @Select("SELECT lesson_id FROM work_hour_record WHERE id = #{workHourId}")
    UUID findLessonIdForWorkHour(@Param("workHourId") UUID workHourId);

    @Select("""
            SELECT id FROM compensation_rule_version
            WHERE workspace_id = #{workspaceId} ORDER BY version_number DESC
            """)
    List<UUID> findRuleIds(@Param("workspaceId") UUID workspaceId);

    @Select("""
            SELECT id FROM compensation_rule_version
            WHERE workspace_id = #{workspaceId} AND status = 'ACTIVE' AND effective_from <= #{date}
              AND (effective_until IS NULL OR effective_until >= #{date})
            ORDER BY effective_from DESC, version_number DESC
            """)
    UUID findRuleIdAt(@Param("workspaceId") UUID workspaceId, @Param("date") LocalDate date);

    @Select("SELECT COUNT(*) FROM work_hour_record WHERE workspace_id = #{workspaceId} AND salary_month >= #{effectiveFrom}")
    long countWorkHoursOnOrAfter(
            @Param("workspaceId") UUID workspaceId,
            @Param("effectiveFrom") LocalDate effectiveFrom);

    @Select("""
            SELECT id, version_number, effective_from, effective_until, status,
                   monthly_base_salary_fen, monthly_obligation_minutes,
                   bottom_salary_strategy, shortfall_deduction_per_hour_fen,
                   duration_basis, threshold_strategy, headcount_basis,
                   one_to_one_hourly_rate_fen
            FROM compensation_rule_version WHERE id = #{ruleId}
            """)
    RuleRow findRule(@Param("ruleId") UUID ruleId);

    @Select("""
            SELECT min_headcount, max_headcount, hourly_rate_fen
            FROM group_rate_band WHERE rule_version_id = #{ruleId} ORDER BY min_headcount
            """)
    List<GroupRateBandView> findRateBandViews(@Param("ruleId") UUID ruleId);

    @Select("""
            SELECT outcome_code, counts_toward_obligation, eligible_for_performance
            FROM outcome_policy WHERE rule_version_id = #{ruleId} ORDER BY outcome_code
            """)
    List<OutcomePolicyView> findOutcomePolicyViews(@Param("ruleId") UUID ruleId);

    record ConfirmationIdentityRow(UUID confirmationId, UUID lessonId) {}
    record LessonTimeRangeRow(UUID id, OffsetDateTime plannedStartAt, int plannedDurationMinutes) {}
    record LessonRow(UUID id, LessonType lessonType, OffsetDateTime plannedStartAt,
                     int plannedDurationMinutes, String status, long version) {}
    record OrderedWorkHourRow(UUID lessonId, OffsetDateTime accountingOccurredAt, int obligationMinutes) {}
    record RecalculationInputRow(UUID workHourId, UUID lessonId, UUID ruleVersionId,
                                 OffsetDateTime accountingOccurredAt, int countedMinutes,
                                 LessonOutcome outcomeCode, int actualDurationMinutes, int plannedHeadcount,
                                 int actualAttendanceHeadcount, int teacherConfirmedHeadcount,
                                 LessonType lessonType) {}
    record RuleRow(UUID id, int versionNumber, LocalDate effectiveFrom, LocalDate effectiveUntil,
                   String status, long monthlyBaseSalaryFen, int monthlyObligationMinutes,
                   BottomSalaryStrategy bottomSalaryStrategy, long shortfallDeductionPerHourFen,
                   DurationBasis durationBasis, ThresholdStrategy thresholdStrategy,
                   HeadcountBasis headcountBasis, long oneToOneHourlyRateFen) {}
    record SalaryMonthRow(UUID id, long configuredBaseSalaryFen, Long baseSalaryCandidateFen,
                          Long confirmedBaseSalaryFen, int obligationTargetMinutes,
                          String status, long version) {}
    record PerformancePayTargetRow(UUID id, Long amountFen, String calculationStatus, LocalDate salaryMonth) {}
    record MonthAggregateRow(int confirmedEffectiveMinutes, int obligationMinutes,
                             int performanceMinutes, long performancePayFen) {}
    record TodayAggregateRow(int confirmedLessons, int actualMinutes,
                             int attendanceCount, long performancePayFen) {}
    record LessonViewRow(UUID id, UUID recurringScheduleId, UUID subjectId, String subjectName, LessonType lessonType,
                         OffsetDateTime plannedStartAt, int plannedDurationMinutes,
                         String status, String source, long version) {}
    record ConfirmationRow(UUID id, UUID lessonId, LessonOutcome outcomeCode,
                           OffsetDateTime actualStartAt, int actualDurationMinutes,
                           int actualAttendanceHeadcount, int teacherConfirmedHeadcount,
                           String note, OffsetDateTime createdAt) {}
    record WorkHourRow(UUID id, OffsetDateTime accountingOccurredAt, LocalDate salaryMonth,
                       int plannedMinutes, int actualMinutes, int countedMinutes,
                       int obligationMinutes, int performanceMinutes, String status) {}
    record LessonGroupRow(UUID groupId, String groupName, String groupStatus,
                          UUID studentId, String displayName, String grade, String disambiguationNote,
                          String studentStatus) {}
}
