package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.auth.persistence.AppUserEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;

import java.util.UUID;

/** Hold the dispatch fence until the authorized request commits or rolls back. */
@Service
public class AgentWorkerRequestExecutor {
    private final AgentWorkerDispatchService dispatches;

    public AgentWorkerRequestExecutor(AgentWorkerDispatchService dispatches) {
        this.dispatches = dispatches;
    }

    @Transactional(rollbackFor = Exception.class)
    public void execute(UUID dispatchId, String grant, UUID workspaceId, String method, String path,
                        AuthorizedRequest action) throws Exception {
        var user = dispatches.authorize(dispatchId, grant, workspaceId, method, path);
        if (action.execute(user) >= 400) {
            TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
        }
    }

    @FunctionalInterface
    public interface AuthorizedRequest {
        int execute(AppUserEntity user) throws Exception;
    }
}
