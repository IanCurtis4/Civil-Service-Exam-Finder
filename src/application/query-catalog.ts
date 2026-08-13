import type {
  CatalogNoticeDetails,
  CatalogNoticeSummary,
  CatalogQueryRepository,
} from '../domain/catalog-query.js';
import {
  calculateRegistrationStatusAt,
  type RegistrationStatusOptions,
} from '../domain/registration-status.js';

export type QueryCatalogListOptions = {
  open?: boolean;
  uf?: string;
  search?: string;
  tags?: readonly string[];
  education?: string;
  deadlineAfter?: string;
  deadlineBefore?: string;
  hasPdf?: boolean;
  sort?: 'registration-end' | 'relevance';
};

export type QueryCatalogOptions = RegistrationStatusOptions;

export class QueryCatalogService {
  private readonly now: () => Date;
  private readonly timeZone: string | undefined;

  constructor(
    private readonly repository: CatalogQueryRepository,
    options: QueryCatalogOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.timeZone = options.timeZone;
  }

  list(options: QueryCatalogListOptions = {}): CatalogNoticeSummary[] {
    const queryNow = this.now();
    const search = this.normalizeSearch(options.search);
    const sort = options.sort ?? 'registration-end';
    if (sort === 'relevance' && search === null) {
      throw new Error('A ordenação por relevância exige --search.');
    }
    const deadlineAfter = this.normalizeDate(options.deadlineAfter, 'Prazo inicial');
    const deadlineBefore = this.normalizeDate(options.deadlineBefore, 'Prazo final');
    if (deadlineAfter !== null && deadlineBefore !== null && deadlineAfter > deadlineBefore) {
      throw new Error('O prazo inicial não pode ser posterior ao prazo final.');
    }
    const notices = this.repository
      .listNotices({
        uf: this.normalizeUf(options.uf),
        search,
        tagSlugs: this.normalizeTagSlugs(options.tags),
        educationLevel: this.normalizeOptionalText(options.education, 'Escolaridade'),
        deadlineAfter,
        deadlineBefore,
        hasPdf: options.hasPdf === true,
        sort,
      })
      .map((notice) => this.withCurrentStatus(notice, queryNow));
    return options.open === true
      ? notices.filter((notice) => notice.registrationStatus === 'open')
      : notices;
  }

  show(id: string): CatalogNoticeDetails | undefined {
    if (id.trim() === '') throw new Error('O identificador do concurso é obrigatório.');
    const notice = this.repository.findNoticeById(id);
    return notice === undefined ? undefined : this.withCurrentStatus(notice, this.now());
  }

  private normalizeUf(value: string | undefined): string | null {
    if (value === undefined) return null;
    const normalized = value.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(normalized)) {
      throw new Error('UF deve conter exatamente duas letras, como SP.');
    }
    return normalized;
  }

  private normalizeSearch(value: string | undefined): string | null {
    if (value === undefined) return null;
    const tokens = value
      .normalize('NFD')
      .replace(/\p{Mark}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu);
    if (tokens === null || tokens.length === 0) {
      throw new Error('A busca deve conter letras ou números.');
    }
    return tokens.map((token) => `"${token}"`).join(' AND ');
  }

  private normalizeTagSlugs(values: readonly string[] | undefined): string[] {
    if (values === undefined) return [];
    const slugs = values.map((value) => value.trim().toLowerCase());
    if (slugs.some((slug) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) {
      throw new Error('Tag deve usar letras minúsculas, números e hífens.');
    }
    return [...new Set(slugs)].sort();
  }

  private normalizeOptionalText(value: string | undefined, label: string): string | null {
    if (value === undefined) return null;
    const normalized = value.trim();
    if (normalized === '') throw new Error(`${label} é obrigatória quando informada.`);
    return normalized;
  }

  private normalizeDate(value: string | undefined, label: string): string | null {
    if (value === undefined) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error(`${label} deve usar o formato AAAA-MM-DD.`);
    }
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new Error(`${label} é inválido.`);
    }
    return value;
  }

  private withCurrentStatus<T extends CatalogNoticeSummary>(notice: T, queryNow: Date): T {
    const status = calculateRegistrationStatusAt(
      notice.registrationStart,
      notice.registrationEnd,
      this.timeZone === undefined
        ? { now: () => queryNow }
        : { now: () => queryNow, timeZone: this.timeZone },
    );
    return { ...notice, registrationStatus: status };
  }
}
