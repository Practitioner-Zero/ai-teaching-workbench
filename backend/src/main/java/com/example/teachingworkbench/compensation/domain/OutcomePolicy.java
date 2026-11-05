package com.example.teachingworkbench.compensation.domain;

/** 异常结果的义务课时与绩效资格是两个独立开关。 */
public record OutcomePolicy(boolean countsTowardObligation, boolean eligibleForPerformance) {
    public static final OutcomePolicy NORMAL = new OutcomePolicy(true, true);
}
