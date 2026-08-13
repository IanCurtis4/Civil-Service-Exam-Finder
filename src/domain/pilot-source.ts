import type { SeedDefinition, SeedPreview } from './seed.js';

export const pilotSourceIds = ['faperj', 'finep'] as const;
export type PilotSourceId = (typeof pilotSourceIds)[number];

export type PilotReviewVerdict = 'relevant' | 'false_positive';

/** A human label for one candidate shown by a pilot preview. */
export type PilotCandidateReview = {
  url: string;
  verdict: PilotReviewVerdict;
};

export type PilotSourceStatus = {
  id: PilotSourceId;
  name: string;
  mode: 'preview_only' | 'blocked';
  robots: {
    enforcement: 'validated_at_execution' | 'blocked_without_request';
    policyUrl: string;
    observedAt: string | null;
  };
  promotion: {
    status: 'requires_manual_review_and_contract_tests' | 'blocked';
    reason: string;
  };
  manualAlternative: string | null;
};

export type PilotPreviewMetrics = {
  candidateCount: number;
  skippedCandidateCount: number;
  candidatePrecision: number | null;
  reviewedCandidateCount: number;
  confirmedCandidateCount: number;
  falsePositiveCount: number;
  pendingManualReviewCount: number;
  candidatesWithDocumentCount: number;
  documentCount: number;
  documentCoverage: number | null;
  blockedItemCount: number;
};

export type PilotPreviewResult =
  | {
      source: PilotSourceStatus;
      status: 'ready';
      seed: SeedDefinition;
      preview: SeedPreview;
      metrics: PilotPreviewMetrics;
    }
  | {
      source: PilotSourceStatus;
      status: 'blocked_by_robots';
      reason: string;
      metrics: PilotPreviewMetrics;
    };

/**
 * Computes auditable preview metrics. Precision is intentionally null until a
 * person reviews candidates: discovery rules alone cannot prove relevance.
 */
export function calculatePilotPreviewMetrics(
  preview: SeedPreview | null,
  reviews: readonly PilotCandidateReview[] = [],
  blockedItemCount = 0,
): PilotPreviewMetrics {
  if (preview === null) {
    return {
      candidateCount: 0,
      skippedCandidateCount: 0,
      candidatePrecision: null,
      reviewedCandidateCount: 0,
      confirmedCandidateCount: 0,
      falsePositiveCount: 0,
      pendingManualReviewCount: 0,
      candidatesWithDocumentCount: 0,
      documentCount: 0,
      documentCoverage: null,
      blockedItemCount,
    };
  }

  const candidateUrls = new Set(preview.candidates.map((candidate) => canonicalUrl(candidate.url)));
  const reviewsByUrl = new Map<string, PilotReviewVerdict>();
  for (const review of reviews) {
    const url = canonicalUrl(review.url);
    if (!candidateUrls.has(url)) {
      throw new Error('A revisão manual contém uma URL que não apareceu na prévia.');
    }
    if (reviewsByUrl.has(url)) {
      throw new Error('A revisão manual contém mais de um veredito para a mesma URL.');
    }
    reviewsByUrl.set(url, review.verdict);
  }

  const reviewedCandidateCount = reviewsByUrl.size;
  const confirmedCandidateCount = [...reviewsByUrl.values()].filter(
    (verdict) => verdict === 'relevant',
  ).length;
  const falsePositiveCount = reviewedCandidateCount - confirmedCandidateCount;
  const candidatesWithDocumentCount = preview.candidates.filter(
    (candidate) => candidate.documentUrls.length > 0,
  ).length;
  const documentCount = preview.candidates.reduce(
    (total, candidate) => total + candidate.documentUrls.length,
    0,
  );

  return {
    candidateCount: preview.candidates.length,
    skippedCandidateCount: preview.skippedCount,
    candidatePrecision:
      reviewedCandidateCount === 0 ? null : confirmedCandidateCount / reviewedCandidateCount,
    reviewedCandidateCount,
    confirmedCandidateCount,
    falsePositiveCount,
    pendingManualReviewCount: preview.candidates.length - reviewedCandidateCount,
    candidatesWithDocumentCount,
    documentCount,
    documentCoverage:
      preview.candidates.length === 0
        ? null
        : candidatesWithDocumentCount / preview.candidates.length,
    blockedItemCount,
  };
}

function canonicalUrl(value: string): string {
  try {
    return new URL(value).href;
  } catch {
    throw new Error('A revisão manual contém uma URL inválida.');
  }
}
