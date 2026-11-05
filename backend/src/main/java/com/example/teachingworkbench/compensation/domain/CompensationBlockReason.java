package com.example.teachingworkbench.compensation.domain;

public enum CompensationBlockReason {
    NONE,
    OUTCOME_POLICY_MISSING,
    MANUAL_THRESHOLD_CONFIRMATION_REQUIRED,
    GROUP_RATE_BANDS_MISSING,
    GROUP_RATE_BANDS_OVERLAP,
    GROUP_RATE_BAND_NOT_UNIQUE,
    INVALID_RATE
}
