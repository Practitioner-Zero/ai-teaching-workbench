package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.UUID;

@Mapper
public interface CompensationRuleVersionRepository extends BaseMapper<CompensationRuleVersionEntity> {
    @Select("""
            SELECT * FROM compensation_rule_version
            WHERE workspace_id = #{workspaceId}
            ORDER BY version_number DESC LIMIT 1
            """)
    CompensationRuleVersionEntity findLatest(@Param("workspaceId") UUID workspaceId);
}
