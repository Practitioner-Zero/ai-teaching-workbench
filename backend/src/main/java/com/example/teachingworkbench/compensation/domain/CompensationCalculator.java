package com.example.teachingworkbench.compensation.domain;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * 不依赖数据库和 Spring 的确定性计算核心。
 * 金额输入输出均为人民币分，单课金额按 HALF_UP 舍入到分。
 */
public final class CompensationCalculator {

    public LessonCompensationResult calculateLesson(
            LessonFact lesson,
            CompensationRule rule,
            int obligationMinutesUsedBeforeLesson) {

        return calculateLessonWithCountedMinutes(
                lesson, rule, obligationMinutesUsedBeforeLesson, lesson.effectiveMinutes(rule.durationBasis()));
    }

    public LessonCompensationResult calculateLessonWithCountedMinutes(
            LessonFact lesson,
            CompensationRule rule,
            int obligationMinutesUsedBeforeLesson,
            int countedMinutes) {

        Objects.requireNonNull(lesson, "lesson");
        Objects.requireNonNull(rule, "rule");
        if (obligationMinutesUsedBeforeLesson < 0) {
            throw new IllegalArgumentException("课前已使用义务分钟不能为负数");
        }

        if (countedMinutes < 0) {
            throw new IllegalArgumentException("有效课时分钟不能为负数");
        }
        OutcomePolicy outcomePolicy = rule.policyFor(lesson.outcome());
        if (outcomePolicy == null) {
            return blocked(countedMinutes, 0, 0, 0,
                    CompensationBlockReason.OUTCOME_POLICY_MISSING);
        }

        MinuteAllocation allocation = allocateMinutes(
                countedMinutes,
                outcomePolicy,
                rule.monthlyObligationMinutes(),
                obligationMinutesUsedBeforeLesson,
                rule.thresholdStrategy());

        if (allocation.blockReason() != CompensationBlockReason.NONE) {
            return blocked(countedMinutes, 0, 0, 0, allocation.blockReason());
        }

        if (allocation.performanceMinutes() == 0) {
            return success(countedMinutes, allocation.obligationMinutes(), 0, 0, 0);
        }

        int billableHeadcount = lesson.headcount(rule.headcountBasis());
        RateResolution rate = resolveHourlyRate(lesson.lessonType(), billableHeadcount, rule);
        if (rate.blockReason() != CompensationBlockReason.NONE) {
            return blocked(countedMinutes, allocation.obligationMinutes(), allocation.performanceMinutes(),
                    billableHeadcount, rate.blockReason());
        }

        long performancePayFen = roundPayFen(allocation.performanceMinutes(), rate.hourlyRateFen());
        return success(countedMinutes, allocation.obligationMinutes(), allocation.performanceMinutes(),
                performancePayFen, billableHeadcount);
    }

    public BaseSalaryCandidate calculateBaseSalaryCandidate(
            CompensationRule rule,
            int confirmedEffectiveMinutes) {

        Objects.requireNonNull(rule, "rule");
        if (confirmedEffectiveMinutes < 0) {
            throw new IllegalArgumentException("已确认有效分钟不能为负数");
        }
        if (confirmedEffectiveMinutes >= rule.monthlyObligationMinutes()) {
            return new BaseSalaryCandidate(rule.monthlyBaseSalaryFen(), false);
        }

        return switch (rule.bottomSalaryStrategy()) {
            case FULL -> new BaseSalaryCandidate(rule.monthlyBaseSalaryFen(), true);
            case PROPORTIONAL -> new BaseSalaryCandidate(
                    proportionalCandidate(rule.monthlyBaseSalaryFen(), confirmedEffectiveMinutes,
                            rule.monthlyObligationMinutes()),
                    true);
            case DEDUCT_BY_SHORTFALL_HOUR -> {
                int shortfallMinutes = rule.monthlyObligationMinutes() - confirmedEffectiveMinutes;
                long deduction = roundPayFen(shortfallMinutes, rule.shortfallDeductionPerHourFen());
                yield new BaseSalaryCandidate(Math.max(0, rule.monthlyBaseSalaryFen() - deduction), true);
            }
            case MANUAL -> new BaseSalaryCandidate(0, true);
        };
    }

    private MinuteAllocation allocateMinutes(
            int countedMinutes,
            OutcomePolicy policy,
            int obligationTargetMinutes,
            int obligationUsedBefore,
            ThresholdStrategy thresholdStrategy) {

        if (countedMinutes == 0) {
            return new MinuteAllocation(0, 0, CompensationBlockReason.NONE);
        }

        // 异常明确“不计义务但允许绩效”时，整节都是绩效，不消耗义务余额。
        if (!policy.countsTowardObligation()) {
            return new MinuteAllocation(0, policy.eligibleForPerformance() ? countedMinutes : 0,
                    CompensationBlockReason.NONE);
        }

        int obligationRemaining = Math.max(0, obligationTargetMinutes - obligationUsedBefore);
        boolean crossesThreshold = obligationRemaining > 0 && obligationRemaining < countedMinutes;

        if (crossesThreshold && thresholdStrategy == ThresholdStrategy.MANUAL) {
            return new MinuteAllocation(0, 0,
                    CompensationBlockReason.MANUAL_THRESHOLD_CONFIRMATION_REQUIRED);
        }

        int obligationMinutes;
        int performanceMinutes;
        switch (thresholdStrategy) {
            case SPLIT_BY_MINUTE -> {
                obligationMinutes = Math.min(countedMinutes, obligationRemaining);
                performanceMinutes = countedMinutes - obligationMinutes;
            }
            case WHOLE_LESSON_OBLIGATION -> {
                if (crossesThreshold) {
                    obligationMinutes = countedMinutes;
                    performanceMinutes = 0;
                } else {
                    obligationMinutes = Math.min(countedMinutes, obligationRemaining);
                    performanceMinutes = countedMinutes - obligationMinutes;
                }
            }
            case WHOLE_LESSON_PERFORMANCE -> {
                if (crossesThreshold) {
                    obligationMinutes = 0;
                    performanceMinutes = countedMinutes;
                } else {
                    obligationMinutes = Math.min(countedMinutes, obligationRemaining);
                    performanceMinutes = countedMinutes - obligationMinutes;
                }
            }
            case MANUAL -> {
                obligationMinutes = Math.min(countedMinutes, obligationRemaining);
                performanceMinutes = countedMinutes - obligationMinutes;
            }
            default -> throw new IllegalStateException("未支持的临界策略: " + thresholdStrategy);
        }

        if (!policy.eligibleForPerformance()) {
            performanceMinutes = 0;
        }
        return new MinuteAllocation(obligationMinutes, performanceMinutes, CompensationBlockReason.NONE);
    }

    private RateResolution resolveHourlyRate(
            LessonType lessonType,
            int billableHeadcount,
            CompensationRule rule) {

        if (lessonType == LessonType.ONE_TO_ONE) {
            return new RateResolution(rule.oneToOneHourlyRateFen(), CompensationBlockReason.NONE);
        }

        List<RateBand> bands = rule.groupRateBands();
        if (bands.isEmpty()) {
            return new RateResolution(0, CompensationBlockReason.GROUP_RATE_BANDS_MISSING);
        }
        if (containsOverlap(bands)) {
            return new RateResolution(0, CompensationBlockReason.GROUP_RATE_BANDS_OVERLAP);
        }

        List<RateBand> matches = bands.stream()
                .filter(band -> band.contains(billableHeadcount))
                .toList();
        if (matches.size() != 1) {
            return new RateResolution(0, CompensationBlockReason.GROUP_RATE_BAND_NOT_UNIQUE);
        }
        return new RateResolution(matches.getFirst().hourlyRateFen(), CompensationBlockReason.NONE);
    }

    private boolean containsOverlap(List<RateBand> bands) {
        List<RateBand> sorted = bands.stream()
                .sorted(Comparator.comparingInt(RateBand::minHeadcount))
                .toList();
        for (int index = 1; index < sorted.size(); index++) {
            if (sorted.get(index - 1).overlaps(sorted.get(index))) {
                return true;
            }
        }
        return false;
    }

    private long proportionalCandidate(long baseSalaryFen, int confirmedMinutes, int targetMinutes) {
        if (targetMinutes == 0) {
            return baseSalaryFen;
        }
        return BigDecimal.valueOf(baseSalaryFen)
                .multiply(BigDecimal.valueOf(confirmedMinutes))
                .divide(BigDecimal.valueOf(targetMinutes), 0, RoundingMode.HALF_UP)
                .longValueExact();
    }

    private long roundPayFen(int performanceMinutes, long hourlyRateFen) {
        return BigDecimal.valueOf(performanceMinutes)
                .multiply(BigDecimal.valueOf(hourlyRateFen))
                .divide(BigDecimal.valueOf(60), 0, RoundingMode.HALF_UP)
                .longValueExact();
    }

    private LessonCompensationResult success(
            int countedMinutes,
            int obligationMinutes,
            int performanceMinutes,
            long performancePayFen,
            int billableHeadcount) {
        return new LessonCompensationResult(countedMinutes, obligationMinutes, performanceMinutes,
                performancePayFen, billableHeadcount, false, CompensationBlockReason.NONE);
    }

    private LessonCompensationResult blocked(
            int countedMinutes,
            int obligationMinutes,
            int performanceMinutes,
            int billableHeadcount,
            CompensationBlockReason reason) {
        return new LessonCompensationResult(countedMinutes, obligationMinutes, performanceMinutes,
                0, billableHeadcount, true, reason);
    }

    private record MinuteAllocation(
            int obligationMinutes,
            int performanceMinutes,
            CompensationBlockReason blockReason) {
    }

    private record RateResolution(long hourlyRateFen, CompensationBlockReason blockReason) {
    }
}
