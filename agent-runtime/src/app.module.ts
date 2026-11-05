import { Module, type DynamicModule } from '@nestjs/common';
import { AgentModule } from './agent/agent.module.js';
import type { AgentServiceOptions } from './agent/agent.contracts.js';

@Module({})
export class AppModule {
  static register(options: AgentServiceOptions): DynamicModule {
    return { module: AppModule, imports: [AgentModule.register(options)] };
  }
}
