package com.example.teachingworkbench.agent.persistence;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.OffsetDateTime;
import java.util.UUID;

@Mapper
public interface AgentWorkerDispatchMapper {
    @Insert("INSERT INTO agent_worker_dispatch (dispatch_id, workspace_id, request_id, conversation_id, user_id, session_id, session_token_hash, input_json, status, expires_at) VALUES (#{dispatchId}, #{workspaceId}, #{requestId}, #{conversationId}, #{userId}, #{sessionId}, #{sessionTokenHash}, #{inputJson}, 'QUEUED', #{expiresAt})")
    int insert(DispatchRow row);

    @Select("SELECT * FROM agent_worker_dispatch WHERE workspace_id = #{workspaceId} AND request_id = #{requestId}")
    DispatchRow findByWorkspaceRequest(@Param("workspaceId") UUID workspaceId, @Param("requestId") UUID requestId);

    @Select("SELECT * FROM agent_worker_dispatch WHERE dispatch_id = #{id} FOR UPDATE")
    DispatchRow lock(@Param("id") UUID id);

    @Update("UPDATE agent_worker_dispatch SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE dispatch_id = #{id} AND status = 'QUEUED'")
    int cancelQueued(@Param("id") UUID id);

    @Select("SELECT s.id AS session_id, s.token_hash AS token_hash, u.status AS user_status, w.owner_user_id AS owner_user_id FROM user_session s JOIN app_user u ON u.id = s.user_id JOIN teacher_workspace w ON w.id = #{workspaceId} WHERE s.id = #{sessionId} AND s.user_id = #{userId} AND s.token_hash = #{sessionTokenHash} AND s.expires_at > CURRENT_TIMESTAMP")
    SessionAuthorization sessionAuthorization(@Param("workspaceId") UUID workspaceId, @Param("userId") UUID userId,
                                              @Param("sessionId") UUID sessionId, @Param("sessionTokenHash") String sessionTokenHash);

    @Update("UPDATE agent_worker_dispatch SET status = 'RUNNING', lease_token = #{leaseToken}, lease_until = #{leaseUntil}, grant_hash = #{grantHash}, grant_expires_at = #{grantExpiresAt}, updated_at = CURRENT_TIMESTAMP WHERE dispatch_id = #{dispatchId} AND status = 'QUEUED' AND expires_at > CURRENT_TIMESTAMP")
    int claim(@Param("dispatchId") UUID dispatchId, @Param("leaseToken") UUID leaseToken,
              @Param("leaseUntil") OffsetDateTime leaseUntil, @Param("grantHash") String grantHash,
              @Param("grantExpiresAt") OffsetDateTime grantExpiresAt);

    @Update("UPDATE agent_worker_dispatch SET lease_token = #{nextLease}, lease_until = #{leaseUntil}, grant_hash = #{grantHash}, grant_expires_at = #{grantExpiresAt}, updated_at = CURRENT_TIMESTAMP WHERE dispatch_id = #{dispatchId} AND status = 'RUNNING' AND lease_token = #{currentLease} AND expires_at > CURRENT_TIMESTAMP AND lease_until > CURRENT_TIMESTAMP")
    int renew(@Param("dispatchId") UUID dispatchId, @Param("currentLease") UUID currentLease,
              @Param("nextLease") UUID nextLease, @Param("leaseUntil") OffsetDateTime leaseUntil,
              @Param("grantHash") String grantHash, @Param("grantExpiresAt") OffsetDateTime grantExpiresAt);

    @Update("UPDATE agent_worker_dispatch SET status = #{status}, grant_hash = NULL, grant_expires_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE dispatch_id = #{dispatchId} AND status = 'RUNNING' AND lease_token = #{leaseToken} AND lease_until > CURRENT_TIMESTAMP AND expires_at > CURRENT_TIMESTAMP")
    int finish(@Param("dispatchId") UUID dispatchId, @Param("leaseToken") UUID leaseToken, @Param("status") String status);

    @Update("UPDATE agent_worker_dispatch SET lease_token = #{leaseToken}, lease_until = #{leaseUntil}, grant_hash = #{grantHash}, grant_expires_at = #{grantExpiresAt}, updated_at = CURRENT_TIMESTAMP WHERE dispatch_id = #{dispatchId} AND status = 'RUNNING' AND lease_until <= CURRENT_TIMESTAMP AND expires_at > CURRENT_TIMESTAMP")
    int reclaim(@Param("dispatchId") UUID dispatchId, @Param("leaseToken") UUID leaseToken,
                @Param("leaseUntil") OffsetDateTime leaseUntil, @Param("grantHash") String grantHash,
                @Param("grantExpiresAt") OffsetDateTime grantExpiresAt);

    record DispatchRow(UUID dispatchId, UUID workspaceId, UUID requestId, UUID conversationId,
                       UUID userId, UUID sessionId, String sessionTokenHash, String inputJson,
                       String status, UUID leaseToken, OffsetDateTime leaseUntil, String grantHash,
                       OffsetDateTime grantExpiresAt, OffsetDateTime expiresAt,
                       OffsetDateTime createdAt, OffsetDateTime updatedAt) {}

    record SessionAuthorization(UUID sessionId, String tokenHash, String userStatus, UUID ownerUserId) {}
}
