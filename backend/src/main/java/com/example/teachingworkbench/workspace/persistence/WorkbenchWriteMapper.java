package com.example.teachingworkbench.workspace.persistence;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.UUID;

@Mapper
public interface WorkbenchWriteMapper {
    @Insert("INSERT INTO lesson_group_member (lesson_group_id, student_id) VALUES (#{groupId}, #{studentId})")
    void insertLessonGroupMember(@Param("groupId") UUID groupId, @Param("studentId") UUID studentId);

    @Delete("DELETE FROM lesson_group_member WHERE lesson_group_id = #{groupId}")
    void deleteLessonGroupMembers(@Param("groupId") UUID groupId);

    @Insert("INSERT INTO lesson_participant (lesson_id, student_id) VALUES (#{lessonId}, #{studentId})")
    void insertLessonParticipant(@Param("lessonId") UUID lessonId, @Param("studentId") UUID studentId);

    @Insert("""
            INSERT INTO recurring_schedule_participant (recurring_schedule_id, student_id)
            VALUES (#{scheduleId}, #{studentId})
            """)
    void insertRecurringScheduleParticipant(
            @Param("scheduleId") UUID scheduleId,
            @Param("studentId") UUID studentId);

    @Insert("""
            INSERT INTO group_rate_band
                (id, rule_version_id, min_headcount, max_headcount, hourly_rate_fen)
            VALUES (#{id}, #{ruleVersionId}, #{minHeadcount}, #{maxHeadcount}, #{hourlyRateFen})
            """)
    void insertGroupRateBand(GroupRateBandInsert band);

    @Insert("""
            INSERT INTO outcome_policy
                (id, rule_version_id, outcome_code, counts_toward_obligation, eligible_for_performance)
            VALUES (#{id}, #{ruleVersionId}, #{outcome}, #{countsTowardObligation}, #{eligibleForPerformance})
            """)
    void insertOutcomePolicy(OutcomePolicyInsert policy);

    @Insert("""
            INSERT INTO lesson_confirmation
                (id, workspace_id, lesson_id, idempotency_key, outcome_code,
                 actual_start_at, actual_duration_minutes, planned_headcount,
                 actual_attendance_headcount, teacher_confirmed_headcount,
                 is_current, current_slot, note)
            VALUES (#{id}, #{workspaceId}, #{lessonId}, #{idempotencyKey}, #{outcomeCode},
                    #{actualStartAt}, #{actualDurationMinutes}, #{plannedHeadcount},
                    #{actualAttendanceHeadcount}, #{teacherConfirmedHeadcount}, TRUE, 1, #{note})
            """)
    void insertConfirmation(ConfirmationInsert row);

    @Insert("""
            INSERT INTO lesson_confirmation_attendee (confirmation_id, student_id)
            VALUES (#{confirmationId}, #{studentId})
            """)
    void insertConfirmationAttendee(
            @Param("confirmationId") UUID confirmationId,
            @Param("studentId") UUID studentId);

    @Insert("""
            INSERT INTO work_hour_record
                (id, workspace_id, lesson_id, confirmation_id, rule_version_id,
                 accounting_occurred_at, salary_month, planned_minutes, actual_minutes,
                 counted_minutes, obligation_minutes, performance_minutes, status)
            VALUES (#{id}, #{workspaceId}, #{lessonId}, #{confirmationId}, #{ruleVersionId},
                    #{accountingAt}, #{salaryMonth}, #{plannedMinutes}, #{actualMinutes},
                    #{countedMinutes}, #{obligationMinutes}, #{performanceMinutes}, #{status})
            """)
    void insertWorkHour(WorkHourInsert row);

    @Insert("""
            INSERT INTO performance_pay_entry
                (id, workspace_id, lesson_id, work_hour_record_id, rule_version_id,
                 lesson_type, billable_headcount, performance_minutes, hourly_rate_fen,
                 amount_fen, calculation_status, block_reason, status)
            VALUES (#{id}, #{workspaceId}, #{lessonId}, #{workHourId}, #{ruleVersionId},
                    #{lessonType}, #{billableHeadcount}, #{performanceMinutes}, #{hourlyRateFen},
                    #{amountFen}, #{calculationStatus}, #{blockReason}, #{status})
            """)
    void insertPerformancePay(PerformancePayInsert row);

    @Update("""
            UPDATE lesson_session SET status = #{status}, version = version + 1
            WHERE id = #{lessonId} AND workspace_id = #{workspaceId} AND version = #{expectedVersion}
            """)
    int updateLessonStatus(
            @Param("lessonId") UUID lessonId,
            @Param("workspaceId") UUID workspaceId,
            @Param("expectedVersion") long expectedVersion,
            @Param("status") String status);

    @Update("""
            UPDATE lesson_session
            SET subject_id = #{subjectId}, lesson_type = #{lessonType}, planned_start_at = #{plannedStartAt},
                planned_duration_minutes = #{plannedDurationMinutes}, version = version + 1
            WHERE id = #{lessonId} AND workspace_id = #{workspaceId}
              AND status = 'SCHEDULED' AND version = #{expectedVersion}
            """)
    int updateScheduledLesson(ScheduledLessonUpdate row);

    @Delete("DELETE FROM lesson_participant WHERE lesson_id = #{lessonId}")
    void deleteLessonParticipants(@Param("lessonId") UUID lessonId);

    @Update("""
            UPDATE lesson_session
            SET status = 'CANCELLED', cancellation_reason = #{reason}, version = version + 1
            WHERE id = #{lessonId} AND workspace_id = #{workspaceId}
              AND status = 'SCHEDULED' AND version = #{expectedVersion}
            """)
    int cancelScheduledLesson(
            @Param("lessonId") UUID lessonId,
            @Param("workspaceId") UUID workspaceId,
            @Param("expectedVersion") long expectedVersion,
            @Param("reason") String reason);

    @Update("""
            UPDATE recurring_schedule
            SET effective_until = #{effectiveUntil}, status = 'ENDED'
            WHERE id = #{scheduleId} AND workspace_id = #{workspaceId} AND status = 'ACTIVE'
            """)
    int endRecurringSchedule(@Param("scheduleId") UUID scheduleId,
                             @Param("workspaceId") UUID workspaceId,
                             @Param("effectiveUntil") LocalDate effectiveUntil);

    @Update("""
            UPDATE lesson_session
            SET status = 'CANCELLED', cancellation_reason = #{reason}, version = version + 1
            WHERE workspace_id = #{workspaceId} AND recurring_schedule_id = #{scheduleId}
              AND status = 'SCHEDULED' AND planned_start_at >= #{fromExclusive}
            """)
    int cancelFutureRecurringLessons(@Param("scheduleId") UUID scheduleId,
                                     @Param("workspaceId") UUID workspaceId,
                                     @Param("fromExclusive") OffsetDateTime fromExclusive,
                                     @Param("reason") String reason);

    @Insert("""
            INSERT INTO salary_month
                (id, workspace_id, salary_month, configured_base_salary_fen,
                 base_salary_candidate_fen, confirmed_base_salary_fen,
                 obligation_target_minutes, status, version)
            VALUES (#{id}, #{workspaceId}, #{salaryMonth}, #{configuredBaseSalaryFen},
                    #{candidateSalaryFen}, #{confirmedSalaryFen},
                    #{obligationTargetMinutes}, #{status}, 0)
            """)
    void insertSalaryMonth(SalaryMonthInsert row);

    @Update("""
            UPDATE salary_month
            SET configured_base_salary_fen = #{configuredBaseSalaryFen},
                base_salary_candidate_fen = #{candidateSalaryFen},
                confirmed_base_salary_fen = #{confirmedSalaryFen},
                obligation_target_minutes = #{obligationTargetMinutes},
                status = #{status}, version = version + 1
            WHERE id = #{id}
            """)
    void updateSalaryMonth(SalaryMonthUpdate row);

    @Update("""
            UPDATE salary_month
            SET confirmed_base_salary_fen = #{confirmedSalaryFen},
                status = 'CONFIRMED', version = version + 1
            WHERE id = #{id} AND workspace_id = #{workspaceId}
              AND status = 'PENDING_CONFIRMATION' AND version = #{expectedVersion}
            """)
    int confirmBaseSalary(
            @Param("id") UUID id,
            @Param("workspaceId") UUID workspaceId,
            @Param("confirmedSalaryFen") long confirmedSalaryFen,
            @Param("expectedVersion") long expectedVersion);

    @Insert("""
            INSERT INTO accounting_adjustment
                (id, workspace_id, target_type, target_id, reason,
                 minute_delta, amount_delta_fen, status)
            VALUES (#{id}, #{workspaceId}, 'SALARY_MONTH_BASE_SALARY', #{salaryMonthId}, #{reason},
                    0, #{amountDeltaFen}, 'ACTIVE')
            """)
    void insertBaseSalaryAdjustment(
            @Param("id") UUID id,
            @Param("workspaceId") UUID workspaceId,
            @Param("salaryMonthId") UUID salaryMonthId,
            @Param("reason") String reason,
            @Param("amountDeltaFen") long amountDeltaFen);

    @Insert("""
            INSERT INTO accounting_adjustment
                (id, workspace_id, target_type, target_id, reason,
                 minute_delta, amount_delta_fen, status)
            VALUES (#{id}, #{workspaceId}, 'PERFORMANCE_PAY_ENTRY', #{targetId}, #{reason},
                    0, #{amountDeltaFen}, 'ACTIVE')
            """)
    void insertPerformancePayAdjustment(
            @Param("id") UUID id,
            @Param("workspaceId") UUID workspaceId,
            @Param("targetId") UUID targetId,
            @Param("reason") String reason,
            @Param("amountDeltaFen") long amountDeltaFen);

    @Insert("""
            INSERT INTO accounting_adjustment
                (id, workspace_id, lesson_id, target_type, target_id, reason,
                 minute_delta, amount_delta_fen, status)
            VALUES (#{id}, #{workspaceId}, #{lessonId}, 'WORK_HOUR_RECORD', #{targetId}, #{reason},
                    #{minuteDelta}, 0, 'ACTIVE')
            """)
    void insertWorkHourAdjustment(
            @Param("id") UUID id,
            @Param("workspaceId") UUID workspaceId,
            @Param("lessonId") UUID lessonId,
            @Param("targetId") UUID targetId,
            @Param("reason") String reason,
            @Param("minuteDelta") int minuteDelta);

    @Insert("""
            INSERT INTO work_hour_recalculation
                (work_hour_record_id, workspace_id, effective_counted_minutes,
                 effective_obligation_minutes, effective_performance_minutes,
                 recalculated_performance_pay_fen)
            VALUES (#{workHourId}, #{workspaceId}, #{countedMinutes}, #{obligationMinutes},
                    #{performanceMinutes}, #{performancePayFen})
            """)
    void insertWorkHourRecalculation(WorkHourRecalculationUpsert row);

    @Update("""
            UPDATE work_hour_recalculation
            SET effective_counted_minutes = #{countedMinutes},
                effective_obligation_minutes = #{obligationMinutes},
                effective_performance_minutes = #{performanceMinutes},
                recalculated_performance_pay_fen = #{performancePayFen},
                updated_at = CURRENT_TIMESTAMP
            WHERE work_hour_record_id = #{workHourId} AND workspace_id = #{workspaceId}
            """)
    int updateWorkHourRecalculation(WorkHourRecalculationUpsert row);

    record GroupRateBandInsert(UUID id, UUID ruleVersionId, int minHeadcount, int maxHeadcount, long hourlyRateFen) {}
    record OutcomePolicyInsert(UUID id, UUID ruleVersionId, String outcome,
                               boolean countsTowardObligation, boolean eligibleForPerformance) {}
    record ConfirmationInsert(UUID id, UUID workspaceId, UUID lessonId, String idempotencyKey,
                              String outcomeCode, OffsetDateTime actualStartAt, int actualDurationMinutes,
                              int plannedHeadcount, int actualAttendanceHeadcount,
                              int teacherConfirmedHeadcount, String note) {}
    record WorkHourInsert(UUID id, UUID workspaceId, UUID lessonId, UUID confirmationId,
                          UUID ruleVersionId, OffsetDateTime accountingAt, LocalDate salaryMonth,
                          int plannedMinutes, int actualMinutes, int countedMinutes,
                          int obligationMinutes, int performanceMinutes, String status) {}
    record PerformancePayInsert(UUID id, UUID workspaceId, UUID lessonId, UUID workHourId,
                                UUID ruleVersionId, String lessonType, int billableHeadcount,
                                int performanceMinutes, Long hourlyRateFen, Long amountFen,
                                String calculationStatus, String blockReason, String status) {}
    record ScheduledLessonUpdate(UUID lessonId, UUID workspaceId, long expectedVersion, UUID subjectId,
                                 String lessonType, OffsetDateTime plannedStartAt,
                                 int plannedDurationMinutes) {}
    record SalaryMonthInsert(UUID id, UUID workspaceId, LocalDate salaryMonth,
                             long configuredBaseSalaryFen, long candidateSalaryFen,
                             Long confirmedSalaryFen, int obligationTargetMinutes, String status) {}
    record SalaryMonthUpdate(UUID id, long configuredBaseSalaryFen, long candidateSalaryFen,
                             Long confirmedSalaryFen, int obligationTargetMinutes, String status) {}
    record WorkHourRecalculationUpsert(UUID workHourId, UUID workspaceId, int countedMinutes,
                                       int obligationMinutes, int performanceMinutes,
                                       Long performancePayFen) {}
}
