package com.example.teachingworkbench.compensation.domain;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class CompensationCalculatorTest {

    private final CompensationCalculator calculator = new CompensationCalculator();

    @Test
    void oneToOneBeforeObligationThresholdHasNoPerformancePay() {
        CompensationRule rule = rule(600, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(new RateBand(2, 6, 18_000)), Map.of());
        LessonFact lesson = oneToOne(LessonOutcome.COMPLETED, 60);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 300);

        assertThat(result.countedMinutes()).isEqualTo(60);
        assertThat(result.obligationMinutes()).isEqualTo(60);
        assertThat(result.performanceMinutes()).isZero();
        assertThat(result.performancePayFen()).isZero();
        assertThat(result.compensationBlocked()).isFalse();
    }

    @Test
    void crossingThresholdSplitsByMinute() {
        CompensationRule rule = rule(600, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(), Map.of());
        LessonFact lesson = oneToOne(LessonOutcome.COMPLETED, 90);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 570);

        assertThat(result.obligationMinutes()).isEqualTo(30);
        assertThat(result.performanceMinutes()).isEqualTo(60);
        assertThat(result.performancePayFen()).isEqualTo(12_000);
    }

    @Test
    void abnormalOutcomeNotCountingObligationButEligibleForPerformanceIsFullyPerformance() {
        CompensationRule rule = rule(600, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(), Map.of(LessonOutcome.TRIAL, new OutcomePolicy(false, true)));
        LessonFact lesson = oneToOne(LessonOutcome.TRIAL, 45);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 120);

        assertThat(result.obligationMinutes()).isZero();
        assertThat(result.performanceMinutes()).isEqualTo(45);
        assertThat(result.performancePayFen()).isEqualTo(9_000);
    }

    @Test
    void groupLessonUsesTheUniqueMatchingRateBand() {
        CompensationRule rule = rule(0, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(new RateBand(2, 3, 18_000), new RateBand(4, 6, 24_000)), Map.of());
        LessonFact lesson = groupLesson(LessonOutcome.COMPLETED, 60, 5);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 0);

        assertThat(result.billableHeadcount()).isEqualTo(5);
        assertThat(result.performanceMinutes()).isEqualTo(60);
        assertThat(result.performancePayFen()).isEqualTo(24_000);
        assertThat(result.compensationBlocked()).isFalse();
    }

    @Test
    void missingGroupRateBandBlocksPayButKeepsWorkHourResult() {
        CompensationRule rule = rule(0, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(new RateBand(2, 3, 18_000)), Map.of());
        LessonFact lesson = groupLesson(LessonOutcome.COMPLETED, 60, 5);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 0);

        assertThat(result.countedMinutes()).isEqualTo(60);
        assertThat(result.performanceMinutes()).isEqualTo(60);
        assertThat(result.performancePayFen()).isZero();
        assertThat(result.compensationBlocked()).isTrue();
        assertThat(result.blockReason()).isEqualTo(CompensationBlockReason.GROUP_RATE_BAND_NOT_UNIQUE);
    }

    @Test
    void overlappingGroupRateBandsBlockPayButKeepWorkHourResult() {
        CompensationRule rule = rule(0, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(new RateBand(2, 5, 18_000), new RateBand(5, 8, 24_000)), Map.of());
        LessonFact lesson = groupLesson(LessonOutcome.COMPLETED, 60, 5);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 0);

        assertThat(result.countedMinutes()).isEqualTo(60);
        assertThat(result.performanceMinutes()).isEqualTo(60);
        assertThat(result.compensationBlocked()).isTrue();
        assertThat(result.blockReason()).isEqualTo(CompensationBlockReason.GROUP_RATE_BANDS_OVERLAP);
    }

    @Test
    void eachLessonRoundsHalfUpToFen() {
        CompensationRule rule = rule(0, ThresholdStrategy.SPLIT_BY_MINUTE, 10_001,
                List.of(), Map.of());
        LessonFact lesson = oneToOne(LessonOutcome.COMPLETED, 1);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 0);

        assertThat(result.performancePayFen()).isEqualTo(167);
    }

    @Test
    void baseSalaryCandidateNeverGoesBelowZero() {
        CompensationRule rule = new CompensationRule(
                100_000,
                600,
                BottomSalaryStrategy.DEDUCT_BY_SHORTFALL_HOUR,
                20_000,
                DurationBasis.ACTUAL,
                ThresholdStrategy.SPLIT_BY_MINUTE,
                HeadcountBasis.ACTUAL_ATTENDANCE,
                12_000,
                List.of(),
                Map.of());

        BaseSalaryCandidate candidate = calculator.calculateBaseSalaryCandidate(rule, 0);

        assertThat(candidate.amountFen()).isZero();
        assertThat(candidate.requiresManualConfirmation()).isTrue();
    }

    @Test
    void manualThresholdStrategyBlocksCrossingLesson() {
        CompensationRule rule = rule(600, ThresholdStrategy.MANUAL, 12_000,
                List.of(), Map.of());
        LessonFact lesson = oneToOne(LessonOutcome.COMPLETED, 60);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 570);

        assertThat(result.countedMinutes()).isEqualTo(60);
        assertThat(result.obligationMinutes()).isZero();
        assertThat(result.performanceMinutes()).isZero();
        assertThat(result.compensationBlocked()).isTrue();
        assertThat(result.blockReason())
                .isEqualTo(CompensationBlockReason.MANUAL_THRESHOLD_CONFIRMATION_REQUIRED);
    }

    @Test
    void missingAbnormalOutcomePolicyBlocksCalculation() {
        CompensationRule rule = rule(600, ThresholdStrategy.SPLIT_BY_MINUTE, 12_000,
                List.of(), Map.of());
        LessonFact lesson = oneToOne(LessonOutcome.LEAVE, 60);

        LessonCompensationResult result = calculator.calculateLesson(lesson, rule, 0);

        assertThat(result.countedMinutes()).isEqualTo(60);
        assertThat(result.compensationBlocked()).isTrue();
        assertThat(result.blockReason()).isEqualTo(CompensationBlockReason.OUTCOME_POLICY_MISSING);
    }

    private CompensationRule rule(
            int obligationMinutes,
            ThresholdStrategy thresholdStrategy,
            long oneToOneRateFen,
            List<RateBand> groupBands,
            Map<LessonOutcome, OutcomePolicy> outcomePolicies) {
        return new CompensationRule(
                500_000,
                obligationMinutes,
                BottomSalaryStrategy.FULL,
                DurationBasis.ACTUAL,
                thresholdStrategy,
                HeadcountBasis.ACTUAL_ATTENDANCE,
                oneToOneRateFen,
                groupBands,
                outcomePolicies);
    }

    private LessonFact oneToOne(LessonOutcome outcome, int actualMinutes) {
        return new LessonFact(LessonType.ONE_TO_ONE, outcome, actualMinutes, actualMinutes, 1, 1, 1);
    }

    private LessonFact groupLesson(LessonOutcome outcome, int actualMinutes, int actualHeadcount) {
        return new LessonFact(LessonType.GROUP, outcome, actualMinutes, actualMinutes,
                actualHeadcount, actualHeadcount, actualHeadcount);
    }
}
