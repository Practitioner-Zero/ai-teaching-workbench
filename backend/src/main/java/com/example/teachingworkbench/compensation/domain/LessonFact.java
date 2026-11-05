package com.example.teachingworkbench.compensation.domain;

import java.util.Objects;

/** 一场课程提交的实际事实。所有时长均使用整数分钟。 */
public record LessonFact(
        LessonType lessonType,
        LessonOutcome outcome,
        int plannedMinutes,
        int actualMinutes,
        int plannedHeadcount,
        int actualAttendanceHeadcount,
        int teacherConfirmedHeadcount) {

    public LessonFact {
        Objects.requireNonNull(lessonType, "lessonType");
        Objects.requireNonNull(outcome, "outcome");
        if (plannedMinutes < 0 || actualMinutes < 0) {
            throw new IllegalArgumentException("课程分钟数不能为负数");
        }
        if (plannedHeadcount < 0 || actualAttendanceHeadcount < 0 || teacherConfirmedHeadcount < 0) {
            throw new IllegalArgumentException("人数不能为负数");
        }
    }

    public int effectiveMinutes(DurationBasis basis) {
        return basis == DurationBasis.PLANNED ? plannedMinutes : actualMinutes;
    }

    public int headcount(HeadcountBasis basis) {
        return switch (basis) {
            case PLANNED -> plannedHeadcount;
            case ACTUAL_ATTENDANCE -> actualAttendanceHeadcount;
            case TEACHER_CONFIRMED -> teacherConfirmedHeadcount;
        };
    }
}
