import {
  calculatePilotPreviewMetrics,
  type PilotCandidateReview,
  type PilotPreviewResult,
  type PilotSourceId,
  type PilotSourceStatus,
} from '../domain/pilot-source.js';
import { AccessPolicyError } from '../infrastructure/http/access-policy-client.js';
import { FAPERJ_ANNUAL_CALLS_SEED } from '../infrastructure/pilots/faperj.js';
import { FINEP_PILOT_STATUS } from '../infrastructure/pilots/finep.js';
import type { SeedPreviewService } from '../infrastructure/seeds/seed-preview.js';

const FAPERJ_PILOT_STATUS: PilotSourceStatus = {
  id: 'faperj',
  name: 'FAPERJ — lista anual de editais e chamadas',
  mode: 'preview_only',
  robots: {
    enforcement: 'validated_at_execution',
    policyUrl: 'https://www.faperj.br/robots.txt',
    observedAt: null,
  },
  promotion: {
    status: 'requires_manual_review_and_contract_tests',
    reason:
      'O piloto só pode virar adaptador padrão após revisão manual da amostra e manutenção dos testes de contrato.',
  },
  manualAlternative: null,
};

/**
 * Built-in source pilots deliberately do not enter the seed registry. They
 * never download documents and FAPERJ reaches the network only through the
 * same access-policy client used by declarative seeds.
 */
export class PilotSourcesService {
  constructor(private readonly previewService: SeedPreviewService) {}

  list(): PilotSourceStatus[] {
    return [FAPERJ_PILOT_STATUS, FINEP_PILOT_STATUS].map((source) => ({
      ...source,
      robots: { ...source.robots },
      promotion: { ...source.promotion },
    }));
  }

  async preview(
    sourceId: PilotSourceId,
    reviews: readonly PilotCandidateReview[] = [],
  ): Promise<PilotPreviewResult> {
    if (sourceId === 'finep') {
      return {
        source: { ...FINEP_PILOT_STATUS, robots: { ...FINEP_PILOT_STATUS.robots } },
        status: 'blocked_by_robots',
        reason: FINEP_PILOT_STATUS.promotion.reason,
        metrics: calculatePilotPreviewMetrics(null, [], 1),
      };
    }

    try {
      const preview = await this.previewService.preview(FAPERJ_ANNUAL_CALLS_SEED);
      return {
        source: { ...FAPERJ_PILOT_STATUS, robots: { ...FAPERJ_PILOT_STATUS.robots } },
        status: 'ready',
        seed: FAPERJ_ANNUAL_CALLS_SEED,
        preview,
        metrics: calculatePilotPreviewMetrics(preview, reviews),
      };
    } catch (error) {
      if (error instanceof AccessPolicyError && error.code === 'robots_disallowed') {
        return {
          source: { ...FAPERJ_PILOT_STATUS, robots: { ...FAPERJ_PILOT_STATUS.robots } },
          status: 'blocked_by_robots',
          reason: error.message,
          metrics: calculatePilotPreviewMetrics(null, [], 1),
        };
      }
      throw error;
    }
  }
}
