import 'reflect-metadata';
import {
  BadRequestException,
  type CanActivate,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  UseGuards,
} from '@nestjs/common';
import { type NestNodeApplication, NodeAdapter } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client, LumenpaneModule, setCurrentClient, type Transport } from './index.js';

@Injectable()
class BrokenGuard implements CanActivate {
  canActivate(): boolean {
    throw new Error('session store down');
  }
}

@Controller('things')
class ThingsController {
  @Get('guarded')
  @UseGuards(BrokenGuard)
  guarded(): string {
    return 'never';
  }

  @Get('crash')
  crash(): never {
    throw new Error('database exploded');
  }

  @Get('missing')
  missing(): never {
    throw new NotFoundException();
  }

  @Get('bad')
  bad(): never {
    throw new BadRequestException();
  }
}

@Module({ controllers: [ThingsController] })
class ThingsModule {}

async function boot(options?: Parameters<typeof LumenpaneModule.forRoot>[0]) {
  const transport: Transport = { send: vi.fn(async () => ({ kind: 'sent' as const })) };
  const client = new Client({
    options: { apiKey: 'pk_x', service: 'api' },
    transport,
    sdkName: 'test',
  });
  const capture = vi.spyOn(client, 'captureException');
  setCurrentClient(client);
  const moduleRef = await Test.createTestingModule({
    imports: [LumenpaneModule.forRoot(options), ThingsModule],
  }).compile();
  const app = moduleRef.createNestApplication<NestNodeApplication>(new NodeAdapter());
  await app.init();
  return { app, capture };
}

afterEach(() => setCurrentClient(undefined));

describe('LumenpaneModule', () => {
  it('reports 5xx errors with route context and leaves the response to Nest', async () => {
    const { app, capture } = await boot();
    const res = await app.inject({ method: 'GET', url: '/things/crash?token=secret' });
    expect(res.statusCode).toBe(500);
    expect(capture).toHaveBeenCalledTimes(1);
    const [error, context] = capture.mock.calls[0] ?? [];
    expect((error as Error).message).toBe('database exploded');
    expect(context?.tags).toMatchObject({
      'nest.handler': 'ThingsController.crash',
      'http.request.method': 'GET',
      'url.path': '/things/crash',
    });
    await app.close();
  });

  it('skips 4xx by default; shouldReport overrides', async () => {
    const quiet = await boot();
    await quiet.app.inject({ method: 'GET', url: '/things/missing' });
    expect(quiet.capture).not.toHaveBeenCalled();
    await quiet.app.close();

    const loud = await boot({ shouldReport: () => true });
    await loud.app.inject({ method: 'GET', url: '/things/bad' });
    expect(loud.capture).toHaveBeenCalledTimes(1);
    await loud.app.close();
  });

  it('reports guard errors only with the exception filter on', async () => {
    const plain = await boot();
    expect((await plain.app.inject({ method: 'GET', url: '/things/guarded' })).statusCode).toBe(
      500,
    );
    expect(plain.capture).not.toHaveBeenCalled();
    await plain.app.close();

    const filtered = await boot({ exceptionFilter: true });
    const res = await filtered.app.inject({ method: 'GET', url: '/things/guarded?x=1' });
    expect(res.statusCode).toBe(500);
    expect(filtered.capture).toHaveBeenCalledTimes(1);
    expect(filtered.capture.mock.calls[0]?.[1]?.tags).toMatchObject({
      'url.path': '/things/guarded',
    });
    // A handler error passes both the interceptor and the filter: one event.
    await filtered.app.inject({ method: 'GET', url: '/things/crash' });
    expect(filtered.capture).toHaveBeenCalledTimes(3);
    expect(filtered.capture.mock.results[2]?.value).toBe(filtered.capture.mock.results[1]?.value);
    await filtered.app.close();
  });
});
