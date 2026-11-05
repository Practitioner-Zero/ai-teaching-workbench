package com.example.teachingworkbench.compensation.domain;

public record BaseSalaryCandidate(long amountFen, boolean requiresManualConfirmation) {
    public BaseSalaryCandidate {
        if (amountFen < 0) {
            throw new IllegalArgumentException("底薪候选不能为负数");
        }
    }
}
