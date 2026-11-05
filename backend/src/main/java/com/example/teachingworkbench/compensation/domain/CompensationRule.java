package com.example.teachingworkbench.compensation.domain;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/** 首版有限字段薪资规则；不接受表达式或脚本。 */
public record CompensationRule(
        long monthlyBaseSalaryFen,
        int monthlyObligationMinutes,
        BottomSalaryStrategy bottomSalaryStrategy,
        long shortfallDeductionPerHourFen,
        DurationBasis durationBasis,
        ThresholdStrategy thresholdStrategy,
        HeadcountBasis headcountBasis,
        long oneToOneHourlyRateFen,
        List<RateBand> groupRateBands,
        Map<LessonOutcome, OutcomePolicy> outcomePolicies) {

    public CompensationRule {
        if (monthlyBaseSalaryFen < 0 || monthlyObligationMinutes < 0
                || shortfallDeductionPerHourFen < 0 || oneToOneHourlyRateFen < 0) {
            throw new IllegalArgumentException("薪资规则金额和义务分钟不能为负数");
        }
        Objects.requireNonNull(bottomSalaryStrategy, "bottomSalaryStrategy");
        Objects.requireNonNull(durationBasis, "durationBasis");
        Objects.requireNonNull(thresholdStrategy, "thresholdStrategy");
        Objects.requireNonNull(headcountBasis, "headcountBasis");
        groupRateBands = groupRateBands == null ? List.of() : List.copyOf(groupRateBands);
        outcomePolicies = outcomePolicies == null ? Map.of() : Map.copyOf(outcomePolicies);
    }

    public CompensationRule(long monthlyBaseSalaryFen,
                            int monthlyObligationMinutes,
                            BottomSalaryStrategy bottomSalaryStrategy,
                            DurationBasis durationBasis,
                            ThresholdStrategy thresholdStrategy,
                            HeadcountBasis headcountBasis,
                            long oneToOneHourlyRateFen,
                            List<RateBand> groupRateBands,
                            Map<LessonOutcome, OutcomePolicy> outcomePolicies) {
        this(monthlyBaseSalaryFen, monthlyObligationMinutes, bottomSalaryStrategy, 0,
                durationBasis, thresholdStrategy, headcountBasis, oneToOneHourlyRateFen,
                groupRateBands, outcomePolicies);
    }

    public OutcomePolicy policyFor(LessonOutcome outcome) {
        return outcome == LessonOutcome.COMPLETED ? OutcomePolicy.NORMAL : outcomePolicies.get(outcome);
    }
}
