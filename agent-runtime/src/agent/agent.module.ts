import { Module, type DynamicModule } from '@nestjs/common';
import { AgentController } from './agent.controller.js';
import { AgentService } from './agent.service.js';
import { AGENT_SERVICE_OPTIONS, type AgentServiceOptions } from './agent.contracts.js';

@Module({})
export class AgentModule {
  static register(options: AgentServiceOptions): DynamicModule {
    return { module: AgentModule, controllers: [AgentController],
      providers: [AgentService, { provide: AGENT_SERVICE_OPTIONS, useValue: options }], exports: [AgentService] };
  }
}
