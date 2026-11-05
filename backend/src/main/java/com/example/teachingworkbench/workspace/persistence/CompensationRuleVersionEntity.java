package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.example.teachingworkbench.compensation.domain.BottomSalaryStrategy;
import com.example.teachingworkbench.compensation.domain.DurationBasis;
import com.example.teachingworkbench.compensation.domain.HeadcountBasis;
import com.example.teachingworkbench.compensation.domain.LessonOutcome;
import com.example.teachingworkbench.compensation.domain.ThresholdStrategy;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@TableName("compensation_rule_version")
public class CompensationRuleVersionEntity {
    @TableId
    private UUID id;
    private UUID workspaceId;
    private int versionNumber;
    private LocalDate effectiveFrom;
    private LocalDate effectiveUntil;
    private String status;
    private long monthlyBaseSalaryFen;
    private int monthlyObligationMinutes;
    private BottomSalaryStrategy bottomSalaryStrategy;
    private long shortfallDeductionPerHourFen;
    private DurationBasis durationBasis;
    private ThresholdStrategy thresholdStrategy;
    private HeadcountBasis headcountBasis;
    private long oneToOneHourlyRateFen;
    @TableField(exist = false)
    private final List<GroupRateBandEntity> groupRateBands = new ArrayList<>();
    @TableField(exist = false)
    private final List<OutcomePolicyEntity> outcomePolicies = new ArrayList<>();

    public CompensationRuleVersionEntity() {
    }

    public CompensationRuleVersionEntity(
            UUID id,
            UUID workspaceId,
            int versionNumber,
            LocalDate effectiveFrom,
            String status,
            long monthlyBaseSalaryFen,
            int monthlyObligationMinutes,
            BottomSalaryStrategy bottomSalaryStrategy,
            long shortfallDeductionPerHourFen,
            DurationBasis durationBasis,
            ThresholdStrategy thresholdStrategy,
            HeadcountBasis headcountBasis,
            long oneToOneHourlyRateFen) {
        this.id = id;
        this.workspaceId = workspaceId;
        this.versionNumber = versionNumber;
        this.effectiveFrom = effectiveFrom;
        this.status = status;
        this.monthlyBaseSalaryFen = monthlyBaseSalaryFen;
        this.monthlyObligationMinutes = monthlyObligationMinutes;
        this.bottomSalaryStrategy = bottomSalaryStrategy;
        this.shortfallDeductionPerHourFen = shortfallDeductionPerHourFen;
        this.durationBasis = durationBasis;
        this.thresholdStrategy = thresholdStrategy;
        this.headcountBasis = headcountBasis;
        this.oneToOneHourlyRateFen = oneToOneHourlyRateFen;
    }

    public void addRateBand(UUID id, int minHeadcount, int maxHeadcount, long hourlyRateFen) {
        groupRateBands.add(new GroupRateBandEntity(id, this.id, minHeadcount, maxHeadcount, hourlyRateFen));
    }

    public void addOutcomePolicy(
            UUID id,
            LessonOutcome outcome,
            boolean countsTowardObligation,
            boolean eligibleForPerformance) {
        outcomePolicies.add(new OutcomePolicyEntity(
                id, this.id, outcome, countsTowardObligation, eligibleForPerformance));
    }

    public UUID getId() {
        return id;
    }

    public int getVersionNumber() {
        return versionNumber;
    }

    public LocalDate getEffectiveFrom() {
        return effectiveFrom;
    }

    public LocalDate getEffectiveUntil() {
        return effectiveUntil;
    }

    public List<GroupRateBandEntity> getGroupRateBands() {
        return List.copyOf(groupRateBands);
    }

    public List<OutcomePolicyEntity> getOutcomePolicies() {
        return List.copyOf(outcomePolicies);
    }

    public void closeAt(LocalDate effectiveUntil) {
        if (effectiveUntil.isBefore(effectiveFrom)) {
            throw new IllegalArgumentException("effectiveUntil must not be before effectiveFrom");
        }
        this.effectiveUntil = effectiveUntil;
    }
}
