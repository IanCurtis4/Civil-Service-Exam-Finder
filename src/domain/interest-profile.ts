import type { NoticeUpsertInput } from './catalog.js';
import type { DocumentKind } from './catalog.js';

export const opportunityTypes = ['concurso', 'fomento', 'mestrado', 'doutorado', 'bolsa'] as const;
export type OpportunityType = (typeof opportunityTypes)[number];

export const targetDeadlineStatuses = ['open', 'upcoming', 'closed', 'unknown'] as const;
export type TargetDeadlineStatus = (typeof targetDeadlineStatuses)[number];

export type InterestProfileCriteria = {
  ufs: string[];
  education: string | null;
  /** Termos obrigatÃ³rios; mantÃ©m o nome da T13 por compatibilidade. */
  terms: string[];
  optionalTerms?: string[];
  excludedTerms?: string[];
  organizations?: string[];
  opportunityTypes?: OpportunityType[];
  areas?: string[];
  audiences?: string[];
  locations?: string[];
  deadlineStatuses?: TargetDeadlineStatus[];
  documentKinds?: DocumentKind[];
  /** Mapa normalizado de termo para grafias equivalentes fornecidas pelo usuÃ¡rio. */
  synonyms?: Record<string, string[]>;
};

export type InterestProfile = {
  id: string;
  name: string;
  criteria: InterestProfileCriteria;
  createdAt: string;
  updatedAt: string;
};

export type InterestProfileInput = {
  name: string;
  criteria: InterestProfileCriteria;
};

export function normalizeProfileText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesInterestProfile(
  notice: NoticeUpsertInput,
  profile: InterestProfile,
): boolean {
  if (
    profile.criteria.ufs.length > 0 &&
    (notice.uf === null || !profile.criteria.ufs.includes(notice.uf))
  ) {
    return false;
  }
  if (
    profile.criteria.education !== null &&
    (notice.educationLevel === null ||
      normalizeProfileText(notice.educationLevel) !==
        normalizeProfileText(profile.criteria.education))
  ) {
    return false;
  }
  const descriptiveFields = [
    notice.title,
    notice.summary ?? '',
    ...notice.positions.map((position) => position.name),
  ].map(normalizeProfileText);
  const organizationField = normalizeProfileText(notice.organization);
  const matchesTerm = (term: string, fields: readonly string[]): boolean => {
    const normalizedTerm = normalizeProfileText(term);
    const escapedTerm = normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapedTerm}(?![\\p{L}\\p{N}])`, 'u');
    return fields.some((field) => pattern.test(field));
  };
  const matchesRequiredTerms =
    profile.criteria.terms.every((term) => matchesTerm(term, descriptiveFields)) ||
    profile.criteria.terms.every((term) => matchesTerm(term, [organizationField]));
  if (!matchesRequiredTerms) return false;

  if (
    (profile.criteria.excludedTerms ?? []).some((term) =>
      matchesTerm(term, [...descriptiveFields, organizationField]),
    )
  ) {
    return false;
  }
  if (
    (profile.criteria.optionalTerms?.length ?? 0) > 0 &&
    !profile.criteria.optionalTerms!.some((term) =>
      matchesTerm(term, [...descriptiveFields, organizationField]),
    )
  ) {
    return false;
  }
  if (
    (profile.criteria.organizations?.length ?? 0) > 0 &&
    !profile.criteria.organizations!.some((term) => matchesTerm(term, [organizationField]))
  ) {
    return false;
  }
  if (
    !matchesAnyConfiguredTerm(profile.criteria.areas, [...descriptiveFields, organizationField]) ||
    !matchesAnyConfiguredTerm(profile.criteria.audiences, [
      ...descriptiveFields,
      organizationField,
    ]) ||
    !matchesAnyConfiguredTerm(profile.criteria.locations, [
      ...descriptiveFields,
      organizationField,
      notice.uf ?? '',
    ])
  ) {
    return false;
  }
  if (
    (profile.criteria.opportunityTypes?.length ?? 0) > 0 &&
    !profile.criteria.opportunityTypes!.some((type) =>
      matchesOpportunityType(type, [...descriptiveFields, organizationField]),
    )
  ) {
    return false;
  }
  if (
    (profile.criteria.deadlineStatuses?.length ?? 0) > 0 &&
    !profile.criteria.deadlineStatuses!.includes(notice.registrationStatus)
  ) {
    return false;
  }
  // O listing PCI ainda nao associa um documento ao item. A regra e conservadora:
  // nao inicia captura quando o perfil exige um tipo de documento verificavel.
  return (profile.criteria.documentKinds?.length ?? 0) === 0;
}

function matchesAnyConfiguredTerm(
  terms: readonly string[] | undefined,
  fields: readonly string[],
): boolean {
  if (terms === undefined || terms.length === 0) return true;
  return terms.some((term) => {
    const normalizedTerm = normalizeProfileText(term);
    const escapedTerm = normalizedTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapedTerm}(?![\\p{L}\\p{N}])`, 'u');
    return fields.some((field) => pattern.test(field));
  });
}

function matchesOpportunityType(type: OpportunityType, fields: readonly string[]): boolean {
  const terms: Record<OpportunityType, readonly string[]> = {
    concurso: ['concurso', 'processo seletivo'],
    fomento: ['fomento', 'chamada publica', 'financiamento'],
    mestrado: ['mestrado'],
    doutorado: ['doutorado'],
    bolsa: ['bolsa'],
  };
  return matchesAnyConfiguredTerm(terms[type], fields);
}
