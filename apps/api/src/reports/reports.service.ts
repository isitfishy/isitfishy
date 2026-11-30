import { BadRequestException, Injectable } from '@nestjs/common';
import { ReportCategory, ReportKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScorerClient } from '../scorer/scorer.client';
import { CreateReportDto, ReportView } from './reports.dto';

/**
 * Drops the query string and fragment: they often carry per-victim tracking tokens,
 * which would let a stored report point back to the person who received it.
 */
export function stripPersonalParts(raw: string): string {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  const url = new URL(withScheme);
  return `${url.protocol}//${url.host}${url.pathname}`;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scorer: ScorerClient,
  ) {}

  async create(dto: CreateReportDto): Promise<ReportView> {
    let url: string;
    try {
      url = stripPersonalParts(dto.url.trim());
    } catch {
      throw new BadRequestException('Not a valid link');
    }
    const { report } = await this.scorer.check(url);
    if (!report) {
      throw new BadRequestException('Not a valid link');
    }
    return this.prisma.report.create({
      data: {
        url,
        host: report.host,
        registeredDomain: report.registered_domain,
        category: dto.category ?? ReportCategory.OTHER,
        kind: dto.kind ?? ReportKind.SCAM,
        score: report.score,
      },
      select: { id: true, createdAt: true },
    });
  }
}
