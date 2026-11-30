import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ScorerClient } from '../scorer/scorer.client';
import { CheckController } from './check.controller';
import {
  DEFAULT_FILE_MAX_BYTES,
  FILE_MAX_BYTES,
  FILE_UPLOAD_LIMITS,
  uploadLimits,
} from './file-upload';

async function controllerWith(scorer: Partial<Record<keyof ScorerClient, jest.Mock>>) {
  const moduleRef = await Test.createTestingModule({
    controllers: [CheckController],
    providers: [
      { provide: ScorerClient, useValue: scorer },
      { provide: FILE_MAX_BYTES, useValue: DEFAULT_FILE_MAX_BYTES },
      { provide: FILE_UPLOAD_LIMITS, useValue: uploadLimits() },
    ],
  }).compile();
  return moduleRef.get(CheckController);
}

describe('CheckController', () => {
  const result = { verdict: 'low', unverified: true, link: null, destination: null, reasons: [] };
  const report = { host: 'x.example', registered_domain: 'x.example', score: 7 };

  it('passes the input to the scorer and returns only the public part', async () => {
    const scorer = { check: jest.fn().mockResolvedValue({ public: result, report }) };
    const controller = await controllerWith(scorer);
    await expect(controller.check({ input: 'hello' })).resolves.toBe(result);
    expect(scorer.check).toHaveBeenCalledWith('hello');
  });

  it('passes an uploaded file to the scorer and returns only the public part', async () => {
    const scorer = { file: jest.fn().mockResolvedValue({ public: result, report: null }) };
    const controller = await controllerWith(scorer);
    const buffer = Buffer.from('%PDF-1.7');
    const upload = { buffer, originalname: 'a.pdf', mimetype: 'application/pdf', size: 8 };
    await expect(controller.checkFile(upload)).resolves.toBe(result);
    expect(scorer.file).toHaveBeenCalledWith({
      data: buffer,
      name: 'a.pdf',
      mime: 'application/pdf',
    });
  });

  it('refuses a request without a file or with an empty one', async () => {
    const scorer = { file: jest.fn() };
    const controller = await controllerWith(scorer);
    await expect(controller.checkFile(undefined)).rejects.toBeInstanceOf(BadRequestException);
    const empty = { buffer: Buffer.alloc(0), originalname: 'a.pdf', mimetype: '', size: 0 };
    await expect(controller.checkFile(empty)).rejects.toBeInstanceOf(BadRequestException);
    expect(scorer.file).not.toHaveBeenCalled();
  });

  it('passes a hash on in lower case', async () => {
    const scorer = { hash: jest.fn().mockResolvedValue({ public: result, report: null }) };
    const controller = await controllerWith(scorer);
    await expect(controller.checkHash({ sha256: 'AB'.repeat(32) })).resolves.toBe(result);
    expect(scorer.hash).toHaveBeenCalledWith('ab'.repeat(32));
  });
});
