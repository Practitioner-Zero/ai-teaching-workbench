package com.example.teachingworkbench.agent.persistence;

import org.apache.ibatis.annotations.*;
import java.time.OffsetDateTime;
import java.util.UUID;

@Mapper
public interface AgentRunMapper {
    @Select("SELECT id FROM teacher_workspace WHERE id = #{workspaceId} FOR UPDATE")
    UUID lockWorkspace(UUID workspaceId);

    @Select("SELECT * FROM agent_run WHERE workspace_id = #{workspaceId} AND request_id = #{requestId}")
    Row find(@Param("workspaceId") UUID workspaceId, @Param("requestId") UUID requestId);

    @Select("SELECT COUNT(*) FROM agent_run WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId} AND state = 'RUNNING' AND lease_until > CURRENT_TIMESTAMP")
    int active(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Select("SELECT * FROM agent_run WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId} AND state = 'COMPLETED' ORDER BY created_at DESC, request_id DESC LIMIT 1")
    Row latest(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Select("SELECT conversation_id, MIN(created_at) AS created_at, MAX(created_at) AS updated_at FROM agent_run WHERE workspace_id = #{workspaceId} GROUP BY conversation_id ORDER BY MAX(created_at) DESC, conversation_id DESC LIMIT 31 OFFSET #{offset}")
    java.util.List<ConversationRow> conversations(@Param("workspaceId") UUID workspaceId, @Param("offset") int offset);

    @Select("SELECT * FROM agent_run WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId} ORDER BY created_at DESC, request_id DESC LIMIT 31 OFFSET #{offset}")
    java.util.List<Row> history(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId, @Param("offset") int offset);

    @Select("SELECT * FROM agent_run WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId} ORDER BY created_at, request_id LIMIT 1")
    Row first(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Select("SELECT * FROM agent_run WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId} AND state = 'COMPLETED' ORDER BY created_at ASC, request_id ASC")
    java.util.List<Row> completedChronological(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Delete("""
            DELETE FROM agent_run
            WHERE workspace_id = #{workspaceId}
              AND conversation_id = #{conversationId}
              AND (created_at > #{createdAt} OR (created_at = #{createdAt} AND request_id >= #{requestId}))
            """)
    int deleteFrom(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId,
                   @Param("createdAt") OffsetDateTime createdAt, @Param("requestId") UUID requestId);

    @Delete("DELETE FROM agent_run WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId}")
    int deleteConversation(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    record ConversationRow(UUID conversationId, OffsetDateTime createdAt, OffsetDateTime updatedAt) {}

    @Insert("INSERT INTO agent_run (workspace_id, request_id, conversation_id, fingerprint, input_json, owner_token, state, lease_until) VALUES (#{workspaceId}, #{requestId}, #{conversationId}, #{fingerprint}, #{inputJson}, #{ownerToken}, 'RUNNING', #{leaseUntil})")
    void insert(Row row);

    @Update("UPDATE agent_run SET state = #{state}, result_json = #{resultJson}, updated_at = CURRENT_TIMESTAMP WHERE workspace_id = #{workspaceId} AND request_id = #{requestId} AND owner_token = #{ownerToken} AND state = 'RUNNING' AND lease_until > CURRENT_TIMESTAMP")
    int finish(@Param("workspaceId") UUID workspaceId, @Param("requestId") UUID requestId, @Param("ownerToken") UUID ownerToken, @Param("state") String state, @Param("resultJson") String resultJson);

    @Update("UPDATE agent_run SET checkpoint_json = #{payload}, checkpoint_version = checkpoint_version + 1, lease_until = #{leaseUntil}, updated_at = CURRENT_TIMESTAMP WHERE workspace_id = #{workspaceId} AND request_id = #{requestId} AND owner_token = #{ownerToken} AND state = 'RUNNING' AND lease_until > CURRENT_TIMESTAMP AND checkpoint_version = #{version}")
    int checkpoint(@Param("workspaceId") UUID workspaceId, @Param("requestId") UUID requestId,
                   @Param("ownerToken") UUID ownerToken, @Param("version") int version,
                   @Param("payload") String payload, @Param("leaseUntil") OffsetDateTime leaseUntil);

    @Update("UPDATE agent_run SET owner_token = #{ownerToken}, state = 'RUNNING', result_json = NULL, lease_until = #{leaseUntil}, updated_at = CURRENT_TIMESTAMP WHERE workspace_id = #{workspaceId} AND request_id = #{requestId} AND ((state = 'RUNNING' AND lease_until <= CURRENT_TIMESTAMP) OR state = 'FAILED') AND checkpoint_json IS NOT NULL")
    int reclaim(@Param("workspaceId") UUID workspaceId, @Param("requestId") UUID requestId,
                @Param("ownerToken") UUID ownerToken, @Param("leaseUntil") OffsetDateTime leaseUntil);

    record Row(UUID workspaceId, UUID requestId, UUID conversationId, String fingerprint, String inputJson,
               UUID ownerToken, String state, String resultJson, OffsetDateTime leaseUntil,
               OffsetDateTime createdAt, OffsetDateTime updatedAt, String checkpointJson, int checkpointVersion) {}
}
