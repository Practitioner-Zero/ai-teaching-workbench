package com.example.teachingworkbench.agent.persistence;

import org.apache.ibatis.annotations.*;
import java.time.OffsetDateTime;
import java.util.UUID;

@Mapper
public interface AgentApprovalMapper {
    @Select("SELECT id, workspace_id, command_type, status, idempotency_key, command_payload, preview_payload, expires_at, executed_entity_id FROM agent_command_candidate WHERE workspace_id = #{workspaceId} AND id = #{candidateId} FOR UPDATE")
    AgentCandidateMapper.CandidateRow lock(@Param("workspaceId") UUID workspaceId, @Param("candidateId") UUID candidateId);
    @Select("SELECT workspace_id, candidate_id, approved_by, command_digest, expires_at FROM agent_candidate_approval WHERE workspace_id = #{workspaceId} AND candidate_id = #{candidateId}")
    Approval find(@Param("workspaceId") UUID workspaceId, @Param("candidateId") UUID candidateId);
    @Insert("INSERT INTO agent_candidate_approval(workspace_id,candidate_id,approved_by,command_digest,expires_at) VALUES(#{workspaceId},#{candidateId},#{approvedBy},#{commandDigest},#{expiresAt})")
    void insert(Approval approval);
    record Approval(UUID workspaceId, UUID candidateId, UUID approvedBy, String commandDigest, OffsetDateTime expiresAt) {}
}
