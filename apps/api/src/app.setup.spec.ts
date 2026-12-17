import { Controller, Post, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as request from 'supertest';
import type { Request } from 'express';
import { configureApp } from './app.setup';

@Controller('echo')
class EchoController {
  @Post()
  echo(@Req() req: Request & { rawBody?: Buffer }) {
    return { raw: req.rawBody?.toString('utf8') ?? null, body: req.body };
  }
}

describe('configureApp', () => {
  const previous = { WEB_URL: process.env.WEB_URL, CORS_ORIGINS: process.env.CORS_ORIGINS };
  let app: NestExpressApplication;

  beforeAll(async () => {
    process.env.WEB_URL = 'https://campus.example.edu';
    delete process.env.CORS_ORIGINS;
    const moduleRef = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    process.env.WEB_URL = previous.WEB_URL;
    process.env.CORS_ORIGINS = previous.CORS_ORIGINS;
  });

  it('captures the raw request bytes for webhook signature checks while still parsing JSON', async () => {
    const payload = '{"event":"payment.captured",  "amount": 1000}';
    const response = await request(app.getHttpServer())
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send(payload)
      .expect(201);
    expect(response.body.raw).toBe(payload);
    expect(response.body.body).toEqual({ event: 'payment.captured', amount: 1000 });
  });

  it('sends hardening headers from Helmet and hides the framework fingerprint', async () => {
    const response = await request(app.getHttpServer()).post('/echo').send({}).expect(201);
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('only grants CORS credentials to the configured web origin', async () => {
    const allowed = await request(app.getHttpServer())
      .post('/echo')
      .set('Origin', 'https://campus.example.edu')
      .send({})
      .expect(201);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://campus.example.edu');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const foreign = await request(app.getHttpServer()).post('/echo').set('Origin', 'https://evil.example').send({});
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });
});
