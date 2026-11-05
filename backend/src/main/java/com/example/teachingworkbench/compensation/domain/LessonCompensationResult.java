package com.example.teachingworkbench.compensation.domain;

/** 单课计算快照；课时结果与课酬阻塞状态分开表达。 */
public record LessonCompensationResult(
        int countedMinutes,
        int obligationMinutes,
        int performanceMinutes,
        long performancePayFen,
        int billableHeadcount,
        boolean compensationBlocked,
        CompensationBlockReason blockReason) {

    public LessonCompensationResult {
        if (countedMinutes < 0 || obligationMinutes < 0 || performanceMinutes < 0 || performancePayFen < 0) {
            throw new IllegalArgumentException("计算结果不能为负数");
        }
        if (obligationMinutes + performanceMinutes > countedMinutes) {
            throw new IllegalArgumentException("义务分钟与绩效分钟不能超过计课分钟");
        }
        if (!compensationBlocked && blockReason != CompensationBlockReason.NONE) {
            throw new IllegalArgumentException("未阻塞结果必须使用 NONE 阻塞原因");
        }
        if (compensationBlocked && blockReason == CompensationBlockReason.NONE) {
            throw new IllegalArgumentException("阻塞结果必须提供阻塞原因");
        }
    }

    public boolean hasPerformancePay() {
        return performancePayFen > 0;
    }
}
