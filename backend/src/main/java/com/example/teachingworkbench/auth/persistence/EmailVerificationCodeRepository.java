package com.example.teachingworkbench.auth.persistence;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.OffsetDateTime;
import java.util.UUID;

@Mapper
public interface EmailVerificationCodeRepository extends BaseMapper<EmailVerificationCodeEntity> {
    @Select("""
            SELECT * FROM email_verification_code
            WHERE email = #{email} AND purpose = #{purpose}
            ORDER BY created_at DESC
            LIMIT 1
            """)
    EmailVerificationCodeEntity findLatest(@Param("email") String email, @Param("purpose") String purpose);

    @Select("""
            SELECT COUNT(*) FROM email_verification_code
            WHERE email = #{email} AND created_at >= #{since}
            """)
    long countByEmailSince(@Param("email") String email, @Param("since") OffsetDateTime since);

    @Select("""
            SELECT COUNT(*) FROM email_verification_code
            WHERE client_ip = #{clientIp} AND created_at >= #{since}
            """)
    long countByIpSince(@Param("clientIp") String clientIp, @Param("since") OffsetDateTime since);

    @Update("""
            UPDATE email_verification_code
            SET attempt_count = attempt_count + 1
            WHERE id = #{id}
            """)
    int incrementAttempt(@Param("id") UUID id);

    @Update("""
            UPDATE email_verification_code
            SET consumed_at = #{consumedAt}
            WHERE id = #{id} AND consumed_at IS NULL
            """)
    int markConsumed(@Param("id") UUID id, @Param("consumedAt") OffsetDateTime consumedAt);
}
