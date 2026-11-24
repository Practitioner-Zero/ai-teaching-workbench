package com.example.teachingworkbench.agent.persistence;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.OffsetDateTime;
import java.util.UUID;

@Mapper
public interface AgentCandidateMapper {
    @Insert("""
            INSERT INTO agent_command_candidate
                (id, workspace_id, command_type, status, idempotency_key, command_payload, preview_payload, expires_at)
            VALUES (#{id}, #{workspaceId}, #{commandType}, 'READY_FOR_CONFIRMATION', #{idempotencyKey},
                    #{commandPayload}, #{previewPayload}, #{expiresAt})
            """)
    void insert(CandidateInsert row);

    @Select("""
            SELECT id, workspace_id, command_type, status, idempotency_key, command_payload, preview_payload, expires_at, executed_entity_id
            FROM agent_command_candidate WHERE id = #{id} AND workspace_id = #{workspaceId}
            """)
    CandidateRow find(@Param("workspaceId") UUID workspaceId, @Param("id") UUID id);

    @Select("""
            SELECT id, workspace_id, command_type, status, idempotency_key, command_payload, preview_payload, expires_at, executed_entity_id
            FROM agent_command_candidate WHERE workspace_id = #{workspaceId} AND idempotency_key = #{idempotencyKey}
            """)
    CandidateRow findByIdempotencyKey(@Param("workspaceId") UUID workspaceId, @Param("idempotencyKey") String idempotencyKey);

    @Update("""
            UPDATE agent_command_candidate SET status = 'EXECUTING'
            WHERE id = #{id} AND workspace_id = #{workspaceId}
              AND status = 'READY_FOR_CONFIRMATION' AND expires_at > CURRENT_TIMESTAMP
            """)
    int markExecuting(@Param("workspaceId") UUID workspaceId, @Param("id") UUID id);

    @Update("""
            UPDATE agent_command_candidate SET status = 'EXECUTED', executed_at = CURRENT_TIMESTAMP
            WHERE id = #{id} AND workspace_id = #{workspaceId} AND status = 'EXECUTING'
            """)
    int markExecuted(@Param("workspaceId") UUID workspaceId, @Param("id") UUID id);

    @Update("""
            UPDATE agent_command_candidate
            SET status = 'EXECUTED', executed_at = CURRENT_TIMESTAMP, executed_entity_id = #{entityId}
            WHERE id = #{id} AND workspace_id = #{workspaceId} AND status = 'EXECUTING'
            """)
    int markCatalogExecuted(@Param("workspaceId") UUID workspaceId, @Param("id") UUID id, @Param("entityId") UUID entityId);

    record CandidateInsert(UUID id, UUID workspaceId, String commandType, String idempotencyKey,
                           String commandPayload, String previewPayload, OffsetDateTime expiresAt) {
    }

    record CandidateRow(UUID id, UUID workspaceId, String commandType, String status, String idempotencyKey,
                        String commandPayload, String previewPayload, OffsetDateTime expiresAt, UUID executedEntityId) {
    }
}
