package com.example.teachingworkbench.compensation.domain;

import java.util.Objects;

/** 班课人数的闭区间费率档位，金额单位为人民币分/小时。 */
public record RateBand(int minHeadcount, int maxHeadcount, long hourlyRateFen) {
    public RateBand {
        if (minHeadcount < 1 || maxHeadcount < minHeadcount) {
            throw new IllegalArgumentException("班课人数档位必须是有效的正整数闭区间");
        }
        if (hourlyRateFen < 0) {
            throw new IllegalArgumentException("课酬费率不能为负数");
        }
    }

    public boolean contains(int headcount) {
        return headcount >= minHeadcount && headcount <= maxHeadcount;
    }

    public boolean overlaps(RateBand other) {
        Objects.requireNonNull(other, "other");
        return minHeadcount <= other.maxHeadcount && other.minHeadcount <= maxHeadcount;
    }
}
