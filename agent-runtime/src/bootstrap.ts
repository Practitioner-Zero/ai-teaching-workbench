import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module.js';
import type { AgentServiceOptions } from './agent/agent.contracts.js';

export async function bootstrapNestAgent(options: {
  port: number;
  host: string;
  serviceOptions: AgentServiceOptions;
}): Promise<NestFastifyApplication<any>> {
  const nestApp = await NestFactory.create<NestFastifyApplication<any>>(
    AppModule.register(options.serviceOptions),
    new FastifyAdapter({ bodyLimit: 22 * 1024 * 1024 }),
    { logger: ["log", "warn", "error"] },
  );
  nestApp.enableCors({
    origin: async (origin: string | undefined) => !origin
      || /^https:\/\/[^/]+\.trycloudflare\.com$/.test(origin)
      || /^http:\/\/(127\.0\.0\.1|localhost):5173$/.test(origin)
      || /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}:5173$/.test(origin)
      || origin === "http://localhost"
      || origin === "capacitor://localhost"
      || origin === "ionic://localhost",
    credentials: true,
  });
  try { await nestApp.listen(options.port, options.host); }
  catch (error) {
    await nestApp.close();
    throw error;
  }
  return nestApp;
}
