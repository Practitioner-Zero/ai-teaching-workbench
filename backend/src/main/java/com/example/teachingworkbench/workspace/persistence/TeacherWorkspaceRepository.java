package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.UUID;

@Mapper
public interface TeacherWorkspaceRepository extends BaseMapper<TeacherWorkspaceEntity> {
    @Select("SELECT * FROM teacher_workspace WHERE bootstrap_idempotency_key = #{key}")
    TeacherWorkspaceEntity findByBootstrapIdempotencyKey(@Param("key") String key);

    @Select("SELECT COUNT(*) FROM teacher_workspace WHERE teacher_external_id = #{externalId}")
    long countByTeacherExternalId(@Param("externalId") String externalId);

    @Select("SELECT COUNT(*) FROM teacher_workspace WHERE owner_user_id = #{userId}")
    long countByOwnerUserId(@Param("userId") UUID userId);

    @Select("SELECT id FROM teacher_workspace WHERE owner_user_id = #{userId} ORDER BY created_at")
    java.util.List<UUID> findIdsByOwnerUserId(@Param("userId") UUID userId);

    @org.apache.ibatis.annotations.Update("UPDATE teacher_workspace SET owner_user_id = #{userId} WHERE id = #{workspaceId} AND owner_user_id IS NULL")
    int claimIfUnowned(@Param("workspaceId") UUID workspaceId, @Param("userId") UUID userId);

    @org.apache.ibatis.annotations.Update("UPDATE teacher_workspace SET owner_user_id = #{userId} WHERE owner_user_id IS NULL")
    int claimAllUnowned(@Param("userId") UUID userId);
}
