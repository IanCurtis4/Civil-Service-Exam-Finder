import {
  normalizeProfileText,
  opportunityTypes,
  targetDeadlineStatuses,
  type OpportunityType,
  type TargetDeadlineStatus,
  type InterestProfile,
  type InterestProfileCriteria,
} from '../domain/interest-profile.js';
import type { InterestProfileRepository } from '../domain/repositories.js';
import { documentKinds, type DocumentKind } from '../domain/catalog.js';

export type SaveInterestProfileOptions = {
  ufs?: readonly string[];
  education?: string;
  terms?: readonly string[];
  optionalTerms?: readonly string[];
  excludedTerms?: readonly string[];
  organizations?: readonly string[];
  opportunityTypes?: readonly OpportunityType[];
  areas?: readonly string[];
  audiences?: readonly string[];
  locations?: readonly string[];
  deadlineStatuses?: readonly TargetDeadlineStatus[];
  documentKinds?: readonly DocumentKind[];
  synonyms?: Readonly<Record<string, readonly string[]>>;
};

export class ManageInterestProfilesService {
  constructor(
    private readonly profiles: InterestProfileRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  save(name: string, options: SaveInterestProfileOptions): InterestProfile {
    const normalizedName = name.trim();
    if (normalizedName === '') throw new Error('O nome do perfil é obrigatório.');
    if (normalizedName.length > 80)
      throw new Error('O nome do perfil deve ter no máximo 80 caracteres.');
    const optionalCriteria = this.optionalCriteria(options);
    const criteria: InterestProfileCriteria = {
      ufs: this.normalizeUfs(options.ufs),
      education: this.normalizeOptionalText(options.education, 'Escolaridade'),
      terms: this.normalizeTerms(options.terms),
      ...optionalCriteria,
    };
    if (
      criteria.ufs.length === 0 &&
      criteria.education === null &&
      criteria.terms.length === 0 &&
      !Object.entries(optionalCriteria).some(
        ([key, value]) =>
          key !== 'synonyms' &&
          (Array.isArray(value) ? value.length > 0 : Object.keys(value).length > 0),
      )
    ) {
      throw new Error('O perfil precisa de ao menos um critério: UF, escolaridade ou termo.');
    }
    return this.profiles.save({ name: normalizedName, criteria }, this.now().toISOString());
  }

  list(): InterestProfile[] {
    return this.profiles.list();
  }

  show(name: string): InterestProfile | undefined {
    return this.profiles.findByName(name);
  }

  delete(name: string): boolean {
    if (name.trim() === '') throw new Error('O nome do perfil é obrigatório.');
    return this.profiles.deleteByName(name);
  }

  private normalizeUfs(values: readonly string[] | undefined): string[] {
    if (values === undefined) return [];
    const ufs = values.map((value) => value.trim().toUpperCase());
    if (ufs.some((uf) => !/^[A-Z]{2}$/.test(uf))) {
      throw new Error('UF deve conter exatamente duas letras, como SP.');
    }
    return [...new Set(ufs)].sort();
  }

  private normalizeOptionalText(value: string | undefined, label: string): string | null {
    if (value === undefined) return null;
    const normalized = value.trim();
    if (normalized === '') throw new Error(`${label} é obrigatória quando informada.`);
    return normalized;
  }

  private normalizeTerms(values: readonly string[] | undefined): string[] {
    if (values === undefined) return [];
    const terms = values.map(normalizeProfileText);
    if (terms.some((term) => term === ''))
      throw new Error('Termo de interesse não pode ser vazio.');
    return [...new Set(terms)].sort();
  }

  private optionalCriteria(
    options: SaveInterestProfileOptions,
  ): Omit<InterestProfileCriteria, 'ufs' | 'education' | 'terms'> {
    const optionalTerms = this.normalizeTerms(options.optionalTerms);
    const excludedTerms = this.normalizeTerms(options.excludedTerms);
    const organizations = this.normalizeTerms(options.organizations);
    const areas = this.normalizeTerms(options.areas);
    const audiences = this.normalizeTerms(options.audiences);
    const locations = this.normalizeTerms(options.locations);
    const opportunityTypeValues = this.normalizeEnum(
      options.opportunityTypes,
      opportunityTypes,
      'Tipo de oportunidade',
    );
    const deadlineStatusValues = this.normalizeEnum(
      options.deadlineStatuses,
      targetDeadlineStatuses,
      'Situacao do prazo',
    );
    const documentKindValues = this.normalizeEnum(
      options.documentKinds,
      documentKinds,
      'Tipo de documento',
    );
    const synonyms = this.normalizeSynonyms(options.synonyms);
    return {
      ...(optionalTerms.length === 0 ? {} : { optionalTerms }),
      ...(excludedTerms.length === 0 ? {} : { excludedTerms }),
      ...(organizations.length === 0 ? {} : { organizations }),
      ...(opportunityTypeValues.length === 0 ? {} : { opportunityTypes: opportunityTypeValues }),
      ...(areas.length === 0 ? {} : { areas }),
      ...(audiences.length === 0 ? {} : { audiences }),
      ...(locations.length === 0 ? {} : { locations }),
      ...(deadlineStatusValues.length === 0 ? {} : { deadlineStatuses: deadlineStatusValues }),
      ...(documentKindValues.length === 0 ? {} : { documentKinds: documentKindValues }),
      ...(Object.keys(synonyms).length === 0 ? {} : { synonyms }),
    };
  }

  private normalizeEnum<T extends string>(
    values: readonly T[] | undefined,
    allowed: readonly T[],
    label: string,
  ): T[] {
    if (values === undefined) return [];
    if (values.some((value) => !allowed.includes(value))) {
      throw new Error(`${label} invalido.`);
    }
    return [...new Set(values)].sort() as T[];
  }

  private normalizeSynonyms(
    values: Readonly<Record<string, readonly string[]>> | undefined,
  ): Record<string, string[]> {
    if (values === undefined) return {};
    const normalized: Record<string, string[]> = {};
    for (const [term, variants] of Object.entries(values)) {
      const key = normalizeProfileText(term);
      const normalizedVariants = this.normalizeTerms(variants);
      if (key === '' || normalizedVariants.length === 0) {
        throw new Error('Sinonimo exige termo e ao menos uma variacao valida.');
      }
      normalized[key] = normalizedVariants;
    }
    return Object.fromEntries(
      Object.entries(normalized).sort(([left], [right]) => left.localeCompare(right)),
    );
  }
}
