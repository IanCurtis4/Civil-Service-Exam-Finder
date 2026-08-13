import type { DocumentKind } from './catalog.js';
import {
  normalizeProfileText,
  type InterestProfile,
  type OpportunityType,
  type TargetDeadlineStatus,
} from './interest-profile.js';
import { getTodayInTimeZone } from './registration-status.js';

export type TargetCandidateInput = {
  seedId: string;
  seedName: string;
  title: string;
  url: string;
  date: string | null;
  documentUrls: readonly string[];
  /** Disponivel para adaptadores futuros apos obter um hash sem fundir por titulo. */
  contentHash?: string | null;
};

export type TargetEvidence = {
  rule: string;
  field: 'title' | 'institution' | 'url' | 'deadline' | 'document';
  matchedText: string;
  excerpt: string;
};

export type TargetClassification = 'matched' | 'uncertain' | 'rejected';
export type TargetProposedAction = 'download' | 'manual_review' | 'do_not_download';

export type TargetDocument = {
  url: string;
  canonicalUrl: string;
  kind: DocumentKind;
  /** Only these seed sources supplied this specific document URL. */
  sourceSeedIds: string[];
  sourceSeeds: Array<{ id: string; name: string }>;
};

export type TargetPreviewCandidate = {
  canonicalUrl: string;
  contentHash: string | null;
  /** Distinct hashes were reported for one merged candidate; never download automatically. */
  hasConflictingContentHashes: boolean;
  sourceSeedIds: string[];
  sourceSeedNames: string[];
  sourceSeeds: Array<{ id: string; name: string }>;
  title: string;
  url: string;
  date: string | null;
  deadlineStatus: TargetDeadlineStatus;
  opportunityTypes: OpportunityType[];
  documents: TargetDocument[];
  classification: TargetClassification;
  proposedAction: TargetProposedAction;
  evidence: TargetEvidence[];
  reasons: string[];
};

export type TargetPreview = {
  profileName: string;
  seedIds: string[];
  dryRun: true;
  candidates: TargetPreviewCandidate[];
  summary: { matched: number; uncertain: number; rejected: number; proposedDownloads: number };
};

const builtInSynonyms: Record<string, readonly string[]> = {
  ti: ['tecnologia da informacao', 'informatica'],
  'tecnologia da informacao': ['ti', 'informatica'],
  informatica: ['ti', 'tecnologia da informacao'],
};

type MergedCandidate = Omit<TargetCandidateInput, 'documentUrls'> & {
  canonicalUrl: string;
  sourceSeeds: Map<string, string>;
  documents: Map<string, Map<string, string>>;
  hasConflictingContentHashes: boolean;
};

type CandidateField = {
  field: TargetEvidence['field'];
  value: string;
};

type OpportunityMatch = {
  type: OpportunityType;
  evidence: Omit<TargetEvidence, 'rule'>;
};

export function canonicalizeTargetUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  url.hostname = url.hostname.toLowerCase();
  if (
    (url.protocol === 'http:' && url.port === '80') ||
    (url.protocol === 'https:' && url.port === '443')
  ) {
    url.port = '';
  }
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_') || key.toLowerCase() === 'fbclid') {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  return url.href;
}

export function createTargetPreview(
  profile: InterestProfile,
  candidates: readonly TargetCandidateInput[],
  now: Date = new Date(),
): TargetPreview {
  const merged = mergeCandidates(candidates);
  const classified = [...merged.values()]
    .map((candidate) => classifyCandidate(profile, candidate, now))
    .sort((left, right) => left.canonicalUrl.localeCompare(right.canonicalUrl));
  return {
    profileName: profile.name,
    seedIds: [...new Set(candidates.map((candidate) => candidate.seedId))].sort(),
    dryRun: true,
    candidates: classified,
    summary: {
      matched: classified.filter((candidate) => candidate.classification === 'matched').length,
      uncertain: classified.filter((candidate) => candidate.classification === 'uncertain').length,
      rejected: classified.filter((candidate) => candidate.classification === 'rejected').length,
      proposedDownloads: classified.filter((candidate) => candidate.proposedAction === 'download')
        .length,
    },
  };
}

function mergeCandidates(
  candidates: readonly TargetCandidateInput[],
): Map<string, MergedCandidate> {
  const normalized = candidates.map((candidate) => ({
    ...candidate,
    canonicalUrl: canonicalizeTargetUrl(candidate.url),
    normalizedHash:
      candidate.contentHash === undefined || candidate.contentHash === null
        ? null
        : candidate.contentHash.toLowerCase(),
  }));
  const parents = normalized.map((_, index) => index);
  const identifierOwners = new Map<string, number>();
  const find = (index: number): number => {
    if (parents[index] === index) return index;
    const root = find(parents[index]!);
    parents[index] = root;
    return root;
  };
  const union = (left: number, right: number): void => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parents[rightRoot] = leftRoot;
  };

  for (const [index, candidate] of normalized.entries()) {
    const identifiers = [
      `url:${candidate.canonicalUrl}`,
      ...(candidate.normalizedHash === null ? [] : [`hash:${candidate.normalizedHash}`]),
    ];
    for (const identifier of identifiers) {
      const owner = identifierOwners.get(identifier);
      if (owner === undefined) identifierOwners.set(identifier, index);
      else union(index, owner);
    }
  }

  const groups = new Map<number, typeof normalized>();
  for (const [index, candidate] of normalized.entries()) {
    const root = find(index);
    const group = groups.get(root) ?? [];
    group.push(candidate);
    groups.set(root, group);
  }
  const merged = new Map<string, MergedCandidate>();
  for (const group of groups.values()) {
    group.sort(
      (left, right) =>
        left.canonicalUrl.localeCompare(right.canonicalUrl) ||
        left.seedId.localeCompare(right.seedId) ||
        left.title.localeCompare(right.title),
    );
    const representative = group[0]!;
    const hashes = [
      ...new Set(
        group
          .map((candidate) => candidate.normalizedHash)
          .filter((hash): hash is string => hash !== null),
      ),
    ];
    const entry: MergedCandidate = {
      ...representative,
      contentHash: hashes.length === 1 ? hashes[0]! : null,
      hasConflictingContentHashes: hashes.length > 1,
      sourceSeeds: new Map(group.map((candidate) => [candidate.seedId, candidate.seedName])),
      documents: new Map(),
    };
    for (const candidate of group) {
      for (const documentUrl of candidate.documentUrls) {
        const canonicalDocumentUrl = canonicalizeTargetUrl(documentUrl);
        const documentSources = entry.documents.get(canonicalDocumentUrl) ?? new Map();
        documentSources.set(candidate.seedId, candidate.seedName);
        entry.documents.set(canonicalDocumentUrl, documentSources);
      }
    }
    merged.set(`url:${representative.canonicalUrl}`, entry);
  }
  return merged;
}

function classifyCandidate(
  profile: InterestProfile,
  candidate: MergedCandidate,
  now: Date,
): TargetPreviewCandidate {
  const documents = [...candidate.documents.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([url, sourceSeeds]) => ({
      url,
      canonicalUrl: url,
      kind: documentKindFor(url),
      sourceSeedIds: [...sourceSeeds.keys()].sort(),
      sourceSeeds: [...sourceSeeds.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([id, name]) => ({ id, name })),
    }));
  const deadlineStatus = deadlineStatusFor(candidate.date, now);
  const evidence: TargetEvidence[] = [];
  const reasons: string[] = [];
  const textFields: CandidateField[] = [
    { field: 'title', value: candidate.title },
    { field: 'institution', value: candidate.seedName },
    { field: 'url', value: candidate.url },
  ];
  const opportunityMatches = opportunityMatchesFor(textFields);
  const opportunityTypeValues = opportunityMatches.map((match) => match.type);
  const excluded = firstEvidence(profile.criteria.excludedTerms ?? [], textFields, profile);
  if (excluded !== null) {
    evidence.push({ ...excluded, rule: 'excluded_term' });
    reasons.push('Termo de exclusao encontrado.');
    return targetResult('rejected', 'do_not_download');
  }

  const required = everyEvidence(profile.criteria.terms, textFields, profile, 'required_term');
  if (required === null) {
    reasons.push('Ao menos um termo obrigatorio nao foi encontrado.');
    return targetResult('rejected', 'do_not_download');
  }
  evidence.push(...required);

  const organization = anyEvidence(
    profile.criteria.organizations ?? [],
    [{ field: 'institution', value: candidate.seedName }],
    profile,
    'organization',
  );
  if (organization === null) {
    reasons.push('Instituicao nao corresponde ao perfil.');
    return targetResult('rejected', 'do_not_download');
  }
  evidence.push(...organization);

  if (
    (profile.criteria.opportunityTypes?.length ?? 0) > 0 &&
    !profile.criteria.opportunityTypes!.some((type) => opportunityTypeValues.includes(type))
  ) {
    reasons.push('Tipo de oportunidade nao corresponde ao perfil.');
    return targetResult('rejected', 'do_not_download');
  }
  for (const match of opportunityMatches.filter((item) =>
    profile.criteria.opportunityTypes?.includes(item.type),
  )) {
    evidence.push({
      rule: 'opportunity_type',
      ...match.evidence,
    });
  }

  for (const [rule, values] of [
    ['area', profile.criteria.areas ?? []],
    ['audience', profile.criteria.audiences ?? []],
    ['location', profile.criteria.locations ?? []],
  ] as const) {
    const matched = anyEvidence(values, textFields, profile, rule);
    if (matched === null) {
      reasons.push(`Regra ${rule} nao corresponde ao candidato.`);
      return targetResult('rejected', 'do_not_download');
    }
    evidence.push(...matched);
  }

  if (candidate.hasConflictingContentHashes) {
    reasons.push('Hashes de conteúdo conflitantes impedem download automático.');
    return targetResult('uncertain', 'manual_review');
  }

  let uncertain = false;
  const optionalTerms = profile.criteria.optionalTerms ?? [];
  if (optionalTerms.length > 0) {
    const optional = firstEvidence(optionalTerms, textFields, profile);
    if (optional === null) {
      uncertain = true;
      reasons.push('Nenhum termo opcional foi encontrado.');
    } else {
      evidence.push({ ...optional, rule: 'optional_term' });
    }
  }

  if ((profile.criteria.ufs?.length ?? 0) > 0 || profile.criteria.education !== null) {
    uncertain = true;
    reasons.push('A semente nao fornece UF ou escolaridade verificavel para este candidato.');
  }

  if ((profile.criteria.deadlineStatuses?.length ?? 0) > 0) {
    if (deadlineStatus === 'unknown') {
      uncertain = true;
      reasons.push('Prazo ausente ou invalido para a regra solicitada.');
    } else if (!profile.criteria.deadlineStatuses!.includes(deadlineStatus)) {
      reasons.push('Situacao do prazo nao corresponde ao perfil.');
      return targetResult('rejected', 'do_not_download');
    } else {
      evidence.push({
        rule: 'deadline_status',
        field: 'deadline',
        matchedText: deadlineStatus,
        excerpt: candidate.date ?? '',
      });
    }
  }

  const desiredDocumentKinds = profile.criteria.documentKinds ?? [];
  const relevantDocuments =
    desiredDocumentKinds.length === 0
      ? documents
      : documents.filter((document) => desiredDocumentKinds.includes(document.kind));
  if (desiredDocumentKinds.length > 0 && documents.length > 0 && relevantDocuments.length === 0) {
    reasons.push('Nenhum documento associado possui o tipo desejado.');
    return targetResult('rejected', 'do_not_download');
  }
  if (desiredDocumentKinds.length > 0 && documents.length === 0) {
    uncertain = true;
    reasons.push('Nao ha documento associado para confirmar o tipo desejado.');
  }
  for (const document of relevantDocuments) {
    evidence.push({
      rule: 'document_kind',
      field: 'document',
      matchedText: document.kind,
      excerpt: document.url,
    });
  }

  if (uncertain) return targetResult('uncertain', 'manual_review');
  if (relevantDocuments.length === 1) return targetResult('matched', 'download');
  if (relevantDocuments.length > 1) {
    reasons.push('Ha mais de um documento associado; escolha manual necessaria.');
    return targetResult('uncertain', 'manual_review');
  }
  reasons.push('Nao ha documento associado para download automatico.');
  return targetResult('matched', 'do_not_download');

  function targetResult(
    classification: TargetClassification,
    proposedAction: TargetProposedAction,
  ): TargetPreviewCandidate {
    return {
      canonicalUrl: candidate.canonicalUrl,
      contentHash: candidate.contentHash?.toLowerCase() ?? null,
      hasConflictingContentHashes: candidate.hasConflictingContentHashes,
      sourceSeedIds: [...candidate.sourceSeeds.keys()].sort(),
      sourceSeedNames: [...candidate.sourceSeeds.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([, name]) => name),
      sourceSeeds: [...candidate.sourceSeeds.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([id, name]) => ({ id, name })),
      title: candidate.title,
      url: candidate.url,
      date: candidate.date,
      deadlineStatus,
      opportunityTypes: opportunityTypeValues,
      documents,
      classification,
      proposedAction,
      evidence,
      reasons,
    };
  }
}

function everyEvidence(
  terms: readonly string[],
  fields: readonly CandidateField[],
  profile: InterestProfile,
  rule: string,
): TargetEvidence[] | null {
  const evidence: TargetEvidence[] = [];
  for (const term of terms) {
    const found = firstEvidence([term], fields, profile);
    if (found === null) return null;
    evidence.push({ ...found, rule });
  }
  return evidence;
}

function anyEvidence(
  terms: readonly string[],
  fields: readonly CandidateField[],
  profile: InterestProfile,
  rule: string,
): TargetEvidence[] | null {
  if (terms.length === 0) return [];
  const found = firstEvidence(terms, fields, profile);
  return found === null ? null : [{ ...found, rule }];
}

function firstEvidence(
  terms: readonly string[],
  fields: readonly CandidateField[],
  profile: InterestProfile,
): Omit<TargetEvidence, 'rule'> | null {
  for (const term of terms) {
    for (const variant of variantsFor(term, profile)) {
      for (const field of fields) {
        if (containsWholeTerm(field.value, variant)) {
          return { field: field.field, matchedText: variant, excerpt: field.value };
        }
      }
    }
  }
  return null;
}

function variantsFor(term: string, profile: InterestProfile): string[] {
  const normalized = normalizeProfileText(term);
  const configured = profile.criteria.synonyms?.[normalized] ?? [];
  const reverseConfigured = Object.entries(profile.criteria.synonyms ?? {})
    .filter(([, variants]) => variants.includes(normalized))
    .map(([canonical]) => canonical);
  return [
    ...new Set([
      normalized,
      ...configured,
      ...(builtInSynonyms[normalized] ?? []),
      ...reverseConfigured,
    ]),
  ];
}

function containsWholeTerm(value: string, term: string): boolean {
  const normalizedValue = normalizeProfileText(value);
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(normalizedValue);
}

function opportunityMatchesFor(fields: readonly CandidateField[]): OpportunityMatch[] {
  const matches: Array<[OpportunityType, readonly string[]]> = [
    ['concurso', ['concurso', 'processo seletivo']],
    ['fomento', ['fomento', 'chamada publica', 'financiamento']],
    ['mestrado', ['mestrado']],
    ['doutorado', ['doutorado']],
    ['bolsa', ['bolsa']],
  ];
  return matches.flatMap(([type, terms]) => {
    const evidence = firstLiteralEvidence(terms, fields);
    return evidence === null ? [] : [{ type, evidence }];
  });
}

function firstLiteralEvidence(
  terms: readonly string[],
  fields: readonly CandidateField[],
): Omit<TargetEvidence, 'rule'> | null {
  for (const term of terms) {
    for (const field of fields) {
      if (containsWholeTerm(field.value, term)) {
        return { field: field.field, matchedText: term, excerpt: field.value };
      }
    }
  }
  return null;
}

function deadlineStatusFor(value: string | null, now: Date): TargetDeadlineStatus {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'unknown';
  const today = getTodayInTimeZone(now);
  return value < today ? 'closed' : 'open';
}

function documentKindFor(url: string): DocumentKind {
  const value = normalizeProfileText(url);
  if (value.includes('retifica')) return 'retificacao';
  if (value.includes('anexo')) return 'anexo';
  if (value.includes('edital')) return 'edital';
  return 'unknown';
}
