package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;
import java.util.UUID;

@Mapper
public interface StudentRepository extends BaseMapper<StudentEntity> {
    @Select("SELECT * FROM student WHERE id = #{id} AND workspace_id = #{workspaceId}")
    StudentEntity findByIdAndWorkspaceId(@Param("id") UUID id, @Param("workspaceId") UUID workspaceId);

    List<StudentEntity> findAllActiveByIds(
            @Param("workspaceId") UUID workspaceId,
            @Param("status") String status,
            @Param("ids") List<UUID> ids);
}
