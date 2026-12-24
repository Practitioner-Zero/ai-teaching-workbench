import { Body, Controller, Get, Inject, Post, Headers, Req, Res } from '@nestjs/common';
import { AgentService } from './agent.service.js';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { customModelConfigSchema, encodeSse, type CustomModelConfig, type UIStreamChunk } from './stream-contract.js';

function parseCustomModelHeaders(headers: { baseUrl?: string; model?: string; apiKey?: string }): { config?: CustomModelConfig; error?: string } {
  const baseUrl = headers.baseUrl?.trim() ?? '';
  const model = headers.model?.trim() ?? '';
  const apiKey = headers.apiKey?.trim() ?? '';
  if (!baseUrl && !model && !apiKey) return {};
  const parsed = customModelConfigSchema.safeParse({ baseUrl, model, apiKey });
  if (!parsed.success) {
    return { error: '自定义模型配置不完整或格式不正确，请检查 Base URL、模型名称与 API Key。' };
  }
  return { config: parsed.data };
}

/**
 * NestJS + Fastify 宿主模块。HTTP 框架只负责协议适配，业务由 AgentService 处理。
 */
@Controller()
export class AgentController {
  constructor(@Inject(AgentService) private readonly agentService: AgentService) {}

  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get('ready')
  async readiness(@Res() response: any) {
    const result = await this.agentService.readiness();
    return response.code(result.status === 'ready' ? 200 : 503).send(result);
  }

  @Post('api/agent/chat/stream')
  async stream(
    @Body() body: unknown,
    @Headers('x-requested-with') requestedWith: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-custom-llm-base-url') customBaseUrl: string | undefined,
    @Headers('x-custom-llm-model') customModelName: string | undefined,
    @Headers('x-custom-llm-api-key') customApiKey: string | undefined,
    @Req() request: any,
    @Res() response: any,
  ) {
    const forwardedFor = request?.headers?.['x-forwarded-for'];
    const clientIp = (typeof forwardedFor === 'string' && forwardedFor.trim()
      ? forwardedFor.split(',')[0].trim()
      : (typeof request?.headers?.['x-real-ip'] === 'string' && request.headers['x-real-ip'].trim())
        || request?.ip
        || request?.raw?.socket?.remoteAddress
        || undefined);
    const customModelResult = parseCustomModelHeaders({ baseUrl: customBaseUrl, model: customModelName, apiKey: customApiKey });
    if (customModelResult.error) {
      return response.code(400).send({ code: 'INVALID_CUSTOM_MODEL_CONFIG', message: customModelResult.error, traceId: crypto.randomUUID() });
    }
    const controller = new AbortController();
    const output = new PassThrough({ highWaterMark: 32 * 1024 });
    const textId = crypto.randomUUID();
    let started = false;
    let receivedText = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const cancel = () => { if (!response.raw.writableFinished) controller.abort(); };
    response.raw.on('close', cancel);
    const write = async (chunk: UIStreamChunk) => {
      controller.signal.throwIfAborted();
      if (!output.write(encodeSse(chunk))) await once(output, 'drain', { signal: controller.signal });
    };
    try {
      const result = await this.agentService.handleChat(body, { requestedWith, cookie, clientIp }, {
        signal: controller.signal,
        customModel: customModelResult.config,
        onStart: () => {
          started = true;
          response.code(200).headers({
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            'x-accel-buffering': 'no',
            'x-vercel-ai-ui-message-stream': 'v1',
          }).send(output);
          output.write(encodeSse({ type: 'start', messageId: crypto.randomUUID() }));
          output.write(encodeSse({ type: 'text-start', id: textId }));
          heartbeat = setInterval(() => {
            if (!controller.signal.aborted && !output.writableEnded) output.write(': ping\n\n');
          }, 10_000);
        },
        onText: async (delta) => {
          receivedText = true;
          await write({ type: 'text-delta', id: textId, delta });
        },
        onProgress: async (stage, label) => {
          if (!started || controller.signal.aborted) return;
          await write({ type: 'data-progress', data: { stage, label } });
        },
      });
      if (!started) return response.code(result.status).send(result.body);
      if (controller.signal.aborted) return;
      if ('answer' in result.body) {
        if (!receivedText) await write({ type: 'text-delta', id: textId, delta: result.body.answer });
        await write({ type: 'text-end', id: textId });
        await write({ type: 'data-result', data: result.body });
        await write({ type: 'finish', finishReason: 'stop' });
      } else {
        await write({ type: 'data-failure', data: { code: result.body.code, status: result.status, traceId: result.body.traceId,
          details: result.body.code === 'AGENT_CLARIFICATION_INVALID' ? result.body.details : undefined } });
        await write({ type: 'error', errorText: result.body.message });
      }
      output.end('data: [DONE]\n\n');
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      response.raw.removeListener('close', cancel);
      if (!output.writableEnded) output.end();
    }
    return response;
  }

  @Post("api/agent/chat")
  async chat(
    @Body() body: unknown,
    @Headers("x-requested-with") requestedWith: string | undefined,
    @Headers("cookie") cookie: string | undefined,
    @Headers('x-custom-llm-base-url') customBaseUrl: string | undefined,
    @Headers('x-custom-llm-model') customModelName: string | undefined,
    @Headers('x-custom-llm-api-key') customApiKey: string | undefined,
    @Req() request: any,
    @Res() response: any,
  ) {
    const forwardedFor = request?.headers?.['x-forwarded-for'];
    const clientIp = (typeof forwardedFor === 'string' && forwardedFor.trim()
      ? forwardedFor.split(',')[0].trim()
      : (typeof request?.headers?.['x-real-ip'] === 'string' && request.headers['x-real-ip'].trim())
        || request?.ip
        || request?.raw?.socket?.remoteAddress
        || undefined);
    const customModelResult = parseCustomModelHeaders({ baseUrl: customBaseUrl, model: customModelName, apiKey: customApiKey });
    if (customModelResult.error) {
      return response.code(400).send({ code: 'INVALID_CUSTOM_MODEL_CONFIG', message: customModelResult.error, traceId: crypto.randomUUID() });
    }
    const result = await this.agentService.handleChat(body, { requestedWith, cookie, clientIp }, { customModel: customModelResult.config });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/model/test')
  async testModel(
    @Body() body: unknown,
    @Headers('x-requested-with') requestedWith: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Res() response: any,
  ) {
    const result = await this.agentService.handleModelTest(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/runs/status')
  async runStatus(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                  @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleRun(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/runs/resume')
  async resumeRun(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                  @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleResume(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/runs/resume/stream')
  async resumeRunStream(
    @Body() body: unknown,
    @Headers('x-requested-with') requestedWith: string | undefined,
    @Headers('cookie') cookie: string | undefined,
    @Headers('x-custom-llm-base-url') customBaseUrl: string | undefined,
    @Headers('x-custom-llm-model') customModelName: string | undefined,
    @Headers('x-custom-llm-api-key') customApiKey: string | undefined,
    @Req() request: any,
    @Res() response: any,
  ) {
    const forwardedFor = request?.headers?.['x-forwarded-for'];
    const clientIp = (typeof forwardedFor === 'string' && forwardedFor.trim()
      ? forwardedFor.split(',')[0].trim()
      : (typeof request?.headers?.['x-real-ip'] === 'string' && request.headers['x-real-ip'].trim())
        || request?.ip
        || request?.raw?.socket?.remoteAddress
        || undefined);
    const customModelResult = parseCustomModelHeaders({ baseUrl: customBaseUrl, model: customModelName, apiKey: customApiKey });
    if (customModelResult.error) {
      return response.code(400).send({ code: 'INVALID_CUSTOM_MODEL_CONFIG', message: customModelResult.error, traceId: crypto.randomUUID() });
    }
    const controller = new AbortController();
    const output = new PassThrough({ highWaterMark: 32 * 1024 });
    const textId = crypto.randomUUID();
    let started = false;
    let receivedText = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const cancel = () => { if (!response.raw.writableFinished) controller.abort(); };
    response.raw.on('close', cancel);
    const write = async (chunk: UIStreamChunk) => {
      controller.signal.throwIfAborted();
      if (!output.write(encodeSse(chunk))) await once(output, 'drain', { signal: controller.signal });
    };
    try {
      const result = await this.agentService.handleResume(body, { requestedWith, cookie, clientIp }, {
        signal: controller.signal,
        customModel: customModelResult.config,
        onStart: () => {
          started = true;
          response.code(200).headers({
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-transform',
            'x-accel-buffering': 'no',
            'x-vercel-ai-ui-message-stream': 'v1',
          }).send(output);
          output.write(encodeSse({ type: 'start', messageId: crypto.randomUUID() }));
          output.write(encodeSse({ type: 'text-start', id: textId }));
          heartbeat = setInterval(() => {
            if (!controller.signal.aborted && !output.writableEnded) output.write(': ping\n\n');
          }, 10_000);
        },
        onText: async (delta) => {
          receivedText = true;
          await write({ type: 'text-delta', id: textId, delta });
        },
        onProgress: async (stage, label) => {
          if (!started || controller.signal.aborted) return;
          await write({ type: 'data-progress', data: { stage, label } });
        },
      });
      if (!started) return response.code(result.status).send(result.body);
      if (controller.signal.aborted) return;
      if ('answer' in result.body) {
        if (!receivedText) await write({ type: 'text-delta', id: textId, delta: result.body.answer });
        await write({ type: 'text-end', id: textId });
        await write({ type: 'data-result', data: result.body });
        await write({ type: 'finish', finishReason: 'stop' });
      } else {
        await write({ type: 'data-failure', data: { code: result.body.code, status: result.status, traceId: result.body.traceId,
          details: result.body.code === 'AGENT_CLARIFICATION_INVALID' ? result.body.details : undefined } });
        await write({ type: 'error', errorText: result.body.message });
      }
      output.end('data: [DONE]\n\n');
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      response.raw.removeListener('close', cancel);
      if (!output.writableEnded) output.end();
    }
    return response;
  }

  @Post('api/agent/runs/cancel')
  async cancelRun(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                  @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleRun(body, { requestedWith, cookie }, true);
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/knowledge/status')
  async knowledgeStatus(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                        @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleKnowledgeStatus(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/knowledge/sync')
  async knowledgeSync(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                      @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleKnowledgeSync(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/knowledge/search')
  async knowledgeSearch(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                        @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleKnowledgeSearch(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/knowledge/parse-file')
  async knowledgeParseFile(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                           @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleKnowledgeParseFile(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }

  @Post('api/agent/speech/transcribe')
  async speechTranscribe(@Body() body: unknown, @Headers('x-requested-with') requestedWith: string | undefined,
                         @Headers('cookie') cookie: string | undefined, @Res() response: any) {
    const result = await this.agentService.handleSpeechTranscribe(body, { requestedWith, cookie });
    return response.code(result.status).send(result.body);
  }
}
