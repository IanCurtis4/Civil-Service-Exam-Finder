export type SourceObservationInput = {
  sourceId: string;
  observedAt: string;
  discoveredCount: number;
  parsedCount: number;
  parserFailureCount: number;
  savedCount: number;
};

export type SourceMetrics = {
  sourceId: string;
  sourceName: string;
  runsCount: number;
  discoveredCount: number;
  parsedCount: number;
  parserFailureCount: number;
  savedCount: number;
  parserCoverage: number | null;
  parserFailureRate: number | null;
  catalogCoverage: number | null;
  lastObservedAt: string | null;
  dataAgeSeconds: number | null;
};
