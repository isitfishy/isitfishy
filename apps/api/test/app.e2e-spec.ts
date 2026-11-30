import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { ScorerClient } from '../src/scorer/scorer.client';

const answer = () =>
  Promise.resolve({
    public: { verdict: 'low', unverified: true, link: null, destination: null, reasons: [] },
    report: null,
  });

describe('API (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ScorerClient)
      .useValue({ check: answer, file: answer, hash: answer })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /healthz', () =>
    request(app.getHttpServer()).get('/healthz').expect(200, { status: 'ok' }));

  it('POST /v1/check validates input', async () => {
    await request(app.getHttpServer()).post('/v1/check').send({ input: '' }).expect(400);
    await request(app.getHttpServer())
      .post('/v1/check')
      .send({ input: 'hi', extra: 1 })
      .expect(400);
    await request(app.getHttpServer()).post('/v1/check').send({ input: 'hi' }).expect(200);
  });

  it('POST /v1/check/file takes a multipart file', async () => {
    await request(app.getHttpServer())
      .post('/v1/check/file')
      .attach('file', Buffer.from('%PDF-1.7'), 'a.pdf')
      .expect(200);
    await request(app.getHttpServer()).post('/v1/check/file').expect(400);
  });

  it('POST /v1/check/hash validates the hash', async () => {
    await request(app.getHttpServer()).post('/v1/check/hash').send({ sha256: 'x' }).expect(400);
    await request(app.getHttpServer())
      .post('/v1/check/hash')
      .send({ sha256: '0'.repeat(64) })
      .expect(200);
  });
});
