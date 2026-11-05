package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;

import java.util.UUID;

@TableName("group_rate_band")
public class GroupRateBandEntity {
    @TableId
    private UUID id;
    private UUID ruleVersionId;
    private int minHeadcount;
    private int maxHeadcount;
    private long hourlyRateFen;

    public GroupRateBandEntity() {
    }

    public GroupRateBandEntity(
            UUID id,
            UUID ruleVersionId,
            int minHeadcount,
            int maxHeadcount,
            long hourlyRateFen) {
        this.id = id;
        this.ruleVersionId = ruleVersionId;
        this.minHeadcount = minHeadcount;
        this.maxHeadcount = maxHeadcount;
        this.hourlyRateFen = hourlyRateFen;
    }

    public UUID getId() {
        return id;
    }

    public int getMinHeadcount() {
        return minHeadcount;
    }

    public int getMaxHeadcount() {
        return maxHeadcount;
    }

    public long getHourlyRateFen() {
        return hourlyRateFen;
    }
}
