package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;

import java.util.UUID;

@TableName("outcome_policy")
public class OutcomePolicyEntity {
    @TableId
    private UUID id;
    private UUID ruleVersionId;
    private LessonOutcome outcomeCode;
    private boolean countsTowardObligation;
    private boolean eligibleForPerformance;

    public OutcomePolicyEntity() {
    }

    public OutcomePolicyEntity(
            UUID id,
            UUID ruleVersionId,
            LessonOutcome outcomeCode,
            boolean countsTowardObligation,
            boolean eligibleForPerformance) {
        this.id = id;
        this.ruleVersionId = ruleVersionId;
        this.outcomeCode = outcomeCode;
        this.countsTowardObligation = countsTowardObligation;
        this.eligibleForPerformance = eligibleForPerformance;
    }

    public UUID getId() {
        return id;
    }

    public LessonOutcome getOutcomeCode() {
        return outcomeCode;
    }

    public boolean isCountsTowardObligation() {
        return countsTowardObligation;
    }

    public boolean isEligibleForPerformance() {
        return eligibleForPerformance;
    }
}
