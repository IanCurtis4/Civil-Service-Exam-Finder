#!/usr/bin/env node

import { Command } from 'commander';
import { readFile } from 'node:fs/promises';

import { loadConfig } from './config.js';
import {
  createExamFinderApplication,
  migrateApplication,
  type ExamFinderApplication,
} from './application/exam-finder-application.js';
import type { PilotCandidateReview, PilotSourceId } from './domain/pilot-source.js';
import {
  formatCatalogDetails,
  formatCatalogList,
  serializeCatalogDetails,
  serializeCatalogList,
} from './presentation/catalog-output.js';

const packageVersion = '0.1.0';

async function withInterruptHandler<T>(
  run: (signal: AbortSignal) => Promise<T>,
): Promise<{ result: T; interrupted: boolean }> {
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once('SIGINT', interrupt);
  try {
    return { result: await run(controller.signal), interrupted: controller.signal.aborted };
  } finally {
    process.removeListener('SIGINT', interrupt);
  }
}

async function withApplication<T>(
  run: (application: ExamFinderApplication) => Promise<T> | T,
): Promise<T> {
  const application = createExamFinderApplication(loadConfig());
  try {
    return await run(application);
  } finally {
    application.close();
  }
}

export function createProgram(): Command {
  const program = new Command();

  program
    .name('exam-finder')
    .description('Descobre e organiza concursos públicos em um catálogo local.')
    .version(packageVersion)
    .showHelpAfterError();

  program
    .command('config')
    .description('Valida a configuração local e mostra os valores efetivos.')
    .action(() => {
      const config = loadConfig();
      process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
    });

  const profiles = program
    .command('profile')
    .description('Gerencia perfis de interesse seletivos.');
  profiles
    .command('save <name>')
    .description('Cria ou atualiza um perfil nomeado.')
    .option('--uf <uf>', 'UF de interesse; pode ser repetida.', collectOption, [])
    .option('--education <level>', 'Escolaridade exata do perfil.')
    .option(
      '--term <text>',
      'Termo em título, órgão, resumo ou cargo; pode ser repetido.',
      collectOption,
      [],
    )
    .option('--optional-term <text>', 'Termo desejavel; pode ser repetido.', collectOption, [])
    .option(
      '--exclude-term <text>',
      'Termo que rejeita o candidato; pode ser repetido.',
      collectOption,
      [],
    )
    .option('--organization <text>', 'Instituicao desejada; pode ser repetido.', collectOption, [])
    .option(
      '--opportunity-type <type>',
      'concurso, fomento, mestrado, doutorado ou bolsa.',
      collectOption,
      [],
    )
    .option('--area <text>', 'Area ou tema desejado; pode ser repetido.', collectOption, [])
    .option('--audience <text>', 'Publico-alvo desejado; pode ser repetido.', collectOption, [])
    .option('--location <text>', 'Localidade desejada; pode ser repetido.', collectOption, [])
    .option('--deadline-status <status>', 'open, upcoming, closed ou unknown.', collectOption, [])
    .option('--document-kind <kind>', 'edital, retificacao, anexo ou unknown.', collectOption, [])
    .option(
      '--synonym <term=variant>',
      'Sinonimo de um termo; pode ser repetido.',
      collectOption,
      [],
    )
    .action(
      async (
        name: string,
        options: {
          uf: string[];
          education?: string;
          term: string[];
          optionalTerm: string[];
          excludeTerm: string[];
          organization: string[];
          opportunityType: string[];
          area: string[];
          audience: string[];
          location: string[];
          deadlineStatus: string[];
          documentKind: string[];
          synonym: string[];
        },
      ) => {
        const profile = await withApplication((application) =>
          application.saveProfile(name, {
            ufs: options.uf,
            terms: options.term,
            optionalTerms: options.optionalTerm,
            excludedTerms: options.excludeTerm,
            organizations: options.organization,
            opportunityTypes: options.opportunityType as Array<
              'concurso' | 'fomento' | 'mestrado' | 'doutorado' | 'bolsa'
            >,
            areas: options.area,
            audiences: options.audience,
            locations: options.location,
            deadlineStatuses: options.deadlineStatus as Array<
              'open' | 'upcoming' | 'closed' | 'unknown'
            >,
            documentKinds: options.documentKind as Array<
              'edital' | 'retificacao' | 'anexo' | 'unknown'
            >,
            synonyms: parseSynonymOptions(options.synonym),
            ...(options.education === undefined ? {} : { education: options.education }),
          }),
        );
        process.stdout.write(`${JSON.stringify(profile)}\n`);
      },
    );
  profiles
    .command('list')
    .description('Lista perfis salvos.')
    .option('--json', 'Emite JSON estável.')
    .action(async (options: { json?: boolean }) => {
      const result = await withApplication((application) => application.listProfiles());
      process.stdout.write(
        options.json ? `${JSON.stringify(result, null, 2)}\n` : formatProfiles(result),
      );
    });
  profiles
    .command('show <name>')
    .description('Mostra os critérios de um perfil.')
    .action(async (name: string) => {
      const profile = await withApplication((application) => application.getProfile(name));
      if (profile === undefined) throw new Error(`Perfil não encontrado: ${name}`);
      process.stdout.write(`${JSON.stringify(profile, null, 2)}\n`);
    });
  profiles
    .command('delete <name>')
    .description('Remove um perfil salvo; não remove dados do catálogo.')
    .action(async (name: string) => {
      const deleted = await withApplication((application) => application.deleteProfile(name));
      if (!deleted) throw new Error(`Perfil não encontrado: ${name}`);
      process.stdout.write(`${JSON.stringify({ name, deleted: true })}\n`);
    });

  const cache = program.command('cache').description('Administra o cache bruto local.');
  cache
    .command('prune')
    .description('Mostra ou remove arquivos brutos antigos; sem --apply apenas mostra a prévia.')
    .option('--older-than <days>', 'Retém arquivos dos últimos dias.', '30')
    .option('--apply', 'Confirma a remoção dos arquivos indicados pela prévia.')
    .action(async (options: { olderThan: string; apply?: boolean }) => {
      const olderThanDays = Number(options.olderThan);
      const result = await withApplication((application) =>
        application.pruneRawCache(olderThanDays, options.apply === true),
      );
      process.stdout.write(`${JSON.stringify(result)}\n`);
    });

  const seed = program.command('seed').description('Administra sementes declarativas de fontes.');
  seed
    .command('validate <file-path>')
    .description('Valida o schema de uma semente sem salvar nem acessar a rede.')
    .action(async (filePath: string) => {
      const definition = await withApplication(async (application) =>
        application.validateSeed(JSON.parse(await readFile(filePath, 'utf8')) as unknown),
      );
      process.stdout.write(
        `${JSON.stringify({ valid: true, id: definition.id, type: definition.type, version: definition.version })}\n`,
      );
    });

  const pilot = program
    .command('pilot')
    .description('Consulta adaptadores-piloto sem promover coleta automática.');
  pilot
    .command('list')
    .description('Mostra a política e a elegibilidade dos pilotos conhecidos.')
    .action(async () => {
      const sources = await withApplication((application) => application.listPilotSources());
      process.stdout.write(`${JSON.stringify(sources, null, 2)}\n`);
    });
  pilot
    .command('preview <source>')
    .description('Executa apenas a prévia permitida; FINEP continua sem acesso automático.')
    .requiredOption('--dry-run', 'Confirma que não haverá download de documentos.')
    .option(
      '--reviews <file-path>',
      'JSON de revisão manual para medir precisão e falsos positivos.',
    )
    .action(async (source: string, options: { reviews?: string }) => {
      if (source !== 'faperj' && source !== 'finep') {
        throw new Error('Piloto deve ser faperj ou finep.');
      }
      const reviews =
        options.reviews === undefined
          ? []
          : parsePilotCandidateReviews(
              JSON.parse(await readFile(options.reviews, 'utf8')) as unknown,
            );
      const result = await withApplication((application) =>
        application.previewPilotSource(source as PilotSourceId, reviews),
      );
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    });
  seed
    .command('add <file-path>')
    .description('Valida e registra uma semente local como active.')
    .action(async (filePath: string) => {
      const stored = await withApplication(async (application) =>
        application.addSeed(JSON.parse(await readFile(filePath, 'utf8')) as unknown, filePath),
      );
      process.stdout.write(`${JSON.stringify(stored)}\n`);
    });
  seed
    .command('pause <id>')
    .description('Pausa uma semente sem apagar seu histórico.')
    .action(async (id: string) => {
      const stored = await withApplication((application) => application.pauseSeed(id));
      process.stdout.write(`${JSON.stringify(stored)}\n`);
    });
  seed
    .command('test <id>')
    .description('Produz candidatos leves; requer --dry-run e nunca baixa documentos.')
    .requiredOption('--dry-run', 'Confirma que a prévia não deve baixar documentos.')
    .action(async (id: string) => {
      const preview = await withApplication((application) => application.testSeedDryRun(id));
      process.stdout.write(`${JSON.stringify(preview, null, 2)}\n`);
    });
  seed
    .command('approve <id> <profile>')
    .description(
      'Registra a autorizaÃ§Ã£o explÃ­cita de um perfil para a configuraÃ§Ã£o atual da semente.',
    )
    .requiredOption('--confirm <word>', 'Digite HABILITAR para confirmar a futura sincronizaÃ§Ã£o.')
    .action(async (id: string, profile: string, options: { confirm: string }) => {
      const approval = await withApplication((application) =>
        application.approveSeedAutomaticDownload(id, profile, options.confirm),
      );
      process.stdout.write(`${JSON.stringify(approval)}\n`);
    });
  seed
    .command('sync <profile>')
    .description(
      'Executa sementes ativas para o perfil; sÃ³ baixa candidato matched com documento Ãºnico e autorizaÃ§Ã£o vÃ¡lida.',
    )
    .option(
      '--seed <id>',
      'Restringe a execuÃ§Ã£o a uma semente; pode ser repetida.',
      collectOption,
      [],
    )
    .action(async (profile: string, options: { seed: string[] }) => {
      const { result, interrupted } = await withApplication((application) =>
        withInterruptHandler((signal) =>
          application.syncAuthorizedSeeds(profile, {
            ...(options.seed.length === 0 ? {} : { seedIds: options.seed }),
            signal,
          }),
        ),
      );
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      if (interrupted) process.exitCode = 130;
      else if (result.status !== 'succeeded') process.exitCode = 1;
    });

  const target = program
    .command('target')
    .description('Classifica candidatos leves de sementes sem baixar documentos.');
  target
    .command('preview <profile>')
    .description('Mostra URL, evidencia, prazo e acao proposta para uma semente.')
    .requiredOption('--seed <id>', 'Semente ativa a avaliar.')
    .action(async (profile: string, options: { seed: string }) => {
      const preview = await withApplication((application) =>
        application.targetPreview(profile, options.seed),
      );
      process.stdout.write(`${JSON.stringify(preview, null, 2)}\n`);
    });

  program
    .command('import-pdf <notice-id> <file-path>')
    .description('Importa explicitamente um PDF local já baixado pelo usuário.')
    .option('--label <label>', 'Rótulo do documento')
    .option('--kind <kind>', 'edital, retificacao, anexo ou unknown', 'edital')
    .action(
      async (noticeId: string, filePath: string, options: { label?: string; kind: string }) => {
        if (!['edital', 'retificacao', 'anexo', 'unknown'].includes(options.kind)) {
          throw new Error('O tipo deve ser edital, retificacao, anexo ou unknown.');
        }
        const result = await withApplication((application) =>
          application.importManualPdf({
            noticeId,
            filePath,
            ...(options.label === undefined ? {} : { label: options.label }),
            kind: options.kind as 'edital' | 'retificacao' | 'anexo' | 'unknown',
          }),
        );
        process.stdout.write(`${JSON.stringify(result)}\n`);
      },
    );

  program
    .command('import-dou <xml-file>')
    .description('Importa uma edição XML do Diário Oficial da União já obtida localmente.')
    .action(async (xmlFile: string) => {
      const xml = await readFile(xmlFile, 'utf8');
      const result = await withApplication((application) => application.importDouEdition(xml));
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (result.failedCount > 0) process.exitCode = 1;
    });

  program
    .command('metrics')
    .description('Mostra cobertura, falhas de parser e idade dos dados por fonte.')
    .action(async () => {
      const metrics = await withApplication((application) => application.sourceMetrics());
      process.stdout.write(`${JSON.stringify(metrics, null, 2)}\n`);
    });

  program
    .command('extract-text')
    .description('Extrai texto de PDFs locais e marca documentos sem camada textual.')
    .action(async () => {
      const result = await withApplication((application) => application.extractDocumentText());
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (result.failedCount > 0) process.exitCode = 1;
    });

  program
    .command('ocr')
    .description('Executa OCR local sob demanda apenas para PDFs já marcados como needs_ocr.')
    .option('--max-pages <count>', 'Máximo de páginas por PDF.', '10')
    .option('--max-cpu-seconds <seconds>', 'Orçamento de CPU por PDF, em segundos.', '60')
    .option(
      '--document <id>',
      'Restringe o OCR a um documento; pode ser repetido.',
      collectOption,
      [],
    )
    .action(async (options: { maxPages: string; maxCpuSeconds: string; document: string[] }) => {
      const result = await withApplication((application) =>
        application.ocrDocuments({
          maxPages: Number(options.maxPages),
          maxCpuTimeMs: Number(options.maxCpuSeconds) * 1_000,
          ...(options.document.length === 0 ? {} : { documentIds: options.document }),
        }),
      );
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (result.failedCount > 0) process.exitCode = 1;
    });

  program
    .command('classify-tags')
    .description('Aplica regras determinísticas ao artigo e ao texto de PDFs locais.')
    .option('--rules <file-path>', 'Arquivo JSON de regras versionadas', 'config/tag-rules.v1.json')
    .action(async (options: { rules: string }) => {
      const result = await withApplication((application) =>
        application.classifyTags({ rulesPath: options.rules }),
      );
      process.stdout.write(`${JSON.stringify(result)}\n`);
    });

  program
    .command('reprocess-tags')
    .description('Reaplica tags usando artigo e texto local já extraído, sem baixar documentos.')
    .option('--rules <file-path>', 'Arquivo JSON de regras versionadas', 'config/tag-rules.v1.json')
    .action(async (options: { rules: string }) => {
      const result = await withApplication((application) =>
        application.reprocessTags(options.rules),
      );
      process.stdout.write(`${JSON.stringify(result)}\n`);
    });

  program
    .command('list')
    .description('Lista concursos por encerramento de inscrições.')
    .option('--open', 'Mostra somente concursos com inscrições abertas.')
    .option('--uf <uf>', 'Filtra por unidade federativa, como SP.')
    .option('--search <text>', 'Busca em título, órgão, cargos, artigo e texto de PDF.')
    .option('--tag <slug>', 'Exige uma tag; pode ser repetida.', collectOption, [])
    .option('--education <level>', 'Filtra pela escolaridade registrada.')
    .option('--deadline-after <date>', 'Exige encerramento em ou após AAAA-MM-DD.')
    .option('--deadline-before <date>', 'Exige encerramento em ou antes de AAAA-MM-DD.')
    .option('--has-pdf', 'Mostra somente concursos com PDF baixado.')
    .option('--sort <field>', 'registration-end (padrão) ou relevance.', 'registration-end')
    .option('--json', 'Emite JSON estável.')
    .action(
      async (options: {
        open?: boolean;
        uf?: string;
        search?: string;
        tag?: string[];
        education?: string;
        deadlineAfter?: string;
        deadlineBefore?: string;
        hasPdf?: boolean;
        sort: string;
        json?: boolean;
      }) => {
        if (options.sort !== 'registration-end' && options.sort !== 'relevance') {
          throw new Error('Ordenação deve ser registration-end ou relevance.');
        }
        const notices = await withApplication((application) =>
          application.listNotices({
            open: options.open === true,
            ...(options.uf === undefined ? {} : { uf: options.uf }),
            ...(options.search === undefined ? {} : { search: options.search }),
            ...(options.tag === undefined ? {} : { tags: options.tag }),
            ...(options.education === undefined ? {} : { education: options.education }),
            ...(options.deadlineAfter === undefined
              ? {}
              : { deadlineAfter: options.deadlineAfter }),
            ...(options.deadlineBefore === undefined
              ? {}
              : { deadlineBefore: options.deadlineBefore }),
            hasPdf: options.hasPdf === true,
            sort: options.sort as 'registration-end' | 'relevance',
          }),
        );
        process.stdout.write(
          options.json ? serializeCatalogList(notices) : formatCatalogList(notices),
        );
      },
    );

  program
    .command('show <id>')
    .description('Mostra um concurso, seus documentos e suas falhas.')
    .option('--json', 'Emite JSON estável.')
    .action(async (id: string, options: { json?: boolean }) => {
      const notice = await withApplication((application) => application.getNotice(id));
      if (notice === undefined) {
        process.stderr.write(`Concurso não encontrado: ${id}\n`);
        process.exitCode = 1;
        return;
      }
      process.stdout.write(
        options.json ? serializeCatalogDetails(notice) : formatCatalogDetails(notice),
      );
    });

  program
    .command('sync')
    .description('Sincroniza concursos da fonte configurada e captura documentos permitidos.')
    .option('--source <source>', 'Fonte a sincronizar', 'pci')
    .option('--metadata-only', 'Não captura notícias nem resolve documentos.')
    .option('--profile <name>', 'Captura somente itens que correspondem ao perfil salvo.')
    .option(
      '--dry-run',
      'Mostra decisao de targeting sem baixar documentos; requer --profile e --seed.',
    )
    .option('--seed <id>', 'Semente a avaliar com --dry-run.')
    .action(
      async (options: {
        source: string;
        metadataOnly?: boolean;
        profile?: string;
        dryRun?: boolean;
        seed?: string;
      }) => {
        if (options.dryRun === true) {
          if (options.profile === undefined || options.seed === undefined) {
            throw new Error('sync --dry-run requer --profile <nome> e --seed <id>.');
          }
          if (options.metadataOnly === true) {
            throw new Error('Nao combine --dry-run com --metadata-only.');
          }
          const preview = await withApplication((application) =>
            application.targetPreview(options.profile!, options.seed!),
          );
          process.stdout.write(`${JSON.stringify(preview, null, 2)}\n`);
          return;
        }
        if (options.seed !== undefined) {
          throw new Error('--seed exige sync --dry-run.');
        }
        const { result, interrupted } = await withApplication((application) =>
          withInterruptHandler((signal) =>
            application.sync({
              source: options.source as 'pci',
              metadataOnly: options.metadataOnly === true,
              ...(options.profile === undefined ? {} : { profileName: options.profile }),
              signal,
            }),
          ),
        );
        process.stdout.write(`${JSON.stringify(result)}\n`);
        if (interrupted) process.exitCode = 130;
        else if (result.status !== 'succeeded') process.exitCode = 1;
      },
    );

  program
    .command('retry-documents')
    .description('Repete apenas downloads remotos que falharam anteriormente.')
    .action(async () => {
      const { result, interrupted } = await withApplication((application) =>
        withInterruptHandler((signal) => application.retryDocuments(signal)),
      );
      process.stdout.write(`${JSON.stringify(result)}\n`);
      if (interrupted) process.exitCode = 130;
      else if (result.failedCount > 0) process.exitCode = 1;
    });

  const database = program.command('db').description('Administra o banco de dados local.');
  database
    .command('migrate')
    .description('Aplica as migrações pendentes do banco SQLite.')
    .action(async () => {
      const applied = migrateApplication(loadConfig());
      const message =
        applied.length === 0
          ? 'Banco de dados já está atualizado.'
          : `Migrações aplicadas: ${applied.join(', ')}.`;
      process.stdout.write(`${message}\n`);
    });

  return program;
}

function collectOption(value: string, previous: string[]): string[] {
  return [...previous, value];
}

function parseSynonymOptions(values: readonly string[]): Record<string, string[]> {
  const synonyms: Record<string, string[]> = {};
  for (const value of values) {
    const separator = value.indexOf('=');
    if (separator <= 0 || separator === value.length - 1) {
      throw new Error('--synonym deve usar o formato termo=variacao.');
    }
    const term = value.slice(0, separator);
    const variant = value.slice(separator + 1);
    synonyms[term] = [...(synonyms[term] ?? []), variant];
  }
  return synonyms;
}

function parsePilotCandidateReviews(value: unknown): PilotCandidateReview[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !Array.isArray((value as { reviews?: unknown }).reviews)
  ) {
    throw new Error('Arquivo de revisões deve conter { "reviews": [{ "url", "verdict" }] }.');
  }
  return (value as { reviews: unknown[] }).reviews.map((review) => {
    if (typeof review !== 'object' || review === null) {
      throw new Error('Cada revisão deve informar url e verdict.');
    }
    const { url, verdict } = review as { url?: unknown; verdict?: unknown };
    if (typeof url !== 'string' || (verdict !== 'relevant' && verdict !== 'false_positive')) {
      throw new Error('Cada revisão deve usar uma URL e verdict relevant ou false_positive.');
    }
    return { url, verdict };
  });
}

function formatProfiles(
  profiles: ReadonlyArray<{
    name: string;
    criteria: { ufs: string[]; education: string | null; terms: string[] };
  }>,
): string {
  if (profiles.length === 0) return 'Nenhum perfil salvo.\n';
  return `${profiles
    .map(
      (profile) =>
        `${profile.name} | UF: ${profile.criteria.ufs.join(', ') || '--'} | Escolaridade: ${
          profile.criteria.education ?? '--'
        } | Termos: ${profile.criteria.terms.join(', ') || '--'}`,
    )
    .join('\n')}\n`;
}

export function runCli(argv: readonly string[] = process.argv): void {
  createProgram().parse(argv);
}

runCli();
