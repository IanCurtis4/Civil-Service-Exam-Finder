import type {
  ApplicationDocument,
  ApplicationNoticeDetails,
  ApplicationNoticeSummary,
} from '../application/exam-finder-application.js';

type JsonListNotice = Pick<
  ApplicationNoticeSummary,
  | 'id'
  | 'organization'
  | 'title'
  | 'uf'
  | 'registrationStatus'
  | 'registrationEnd'
  | 'downloadStatus'
  | 'sourceArticleUrl'
  | 'lastSeenAt'
>;

type JsonDocument = Pick<
  ApplicationDocument,
  | 'id'
  | 'kind'
  | 'label'
  | 'originType'
  | 'originUrl'
  | 'finalUrl'
  | 'status'
  | 'failureCode'
  | 'failureDetail'
  | 'contentSha256'
  | 'filePath'
  | 'mimeType'
  | 'byteSize'
  | 'discoveredAt'
  | 'downloadedAt'
  | 'lastAttemptAt'
>;

export function serializeCatalogList(notices: readonly ApplicationNoticeSummary[]): string {
  const output: JsonListNotice[] = notices.map((notice) => ({
    id: notice.id,
    organization: notice.organization,
    title: notice.title,
    uf: notice.uf,
    registrationStatus: notice.registrationStatus,
    registrationEnd: notice.registrationEnd,
    downloadStatus: notice.downloadStatus,
    sourceArticleUrl: notice.sourceArticleUrl,
    lastSeenAt: notice.lastSeenAt,
  }));
  return `${JSON.stringify(output, null, 2)}\n`;
}

export function serializeCatalogDetails(notice: ApplicationNoticeDetails): string {
  const documents = notice.documents.map(toJsonDocument);
  return `${JSON.stringify(
    {
      id: notice.id,
      source: notice.source,
      organization: notice.organization,
      title: notice.title,
      summary: notice.summary,
      educationLevel: notice.educationLevel,
      vacanciesSalaryRaw: notice.vacanciesSalaryRaw,
      region: notice.region,
      uf: notice.uf,
      registrationStart: notice.registrationStart,
      registrationEnd: notice.registrationEnd,
      registrationStatus: notice.registrationStatus,
      sourceOpenFlag: notice.sourceOpenFlag,
      sourceArticleUrl: notice.sourceArticleUrl,
      officialUrl: notice.officialUrl,
      sourceUpdatedAt: notice.sourceUpdatedAt,
      firstSeenAt: notice.firstSeenAt,
      lastSeenAt: notice.lastSeenAt,
      positions: notice.positions.map((position) => ({
        id: position.id,
        name: position.name,
        normalizedName: position.normalizedName,
      })),
      documents,
      tags: notice.tags,
      failures: documents.filter(
        (document) => document.status === 'failed' || document.status === 'rejected',
      ),
    },
    null,
    2,
  )}\n`;
}

export function formatCatalogList(notices: readonly ApplicationNoticeSummary[]): string {
  if (notices.length === 0) return 'Nenhum concurso encontrado.\n';
  return `${notices
    .map(
      (notice) =>
        `${notice.id} | ${notice.registrationStatus} | ${notice.uf ?? '--'} | ${
          notice.registrationEnd ?? 'prazo desconhecido'
        } | ${notice.organization} — ${notice.title}`,
    )
    .join('\n')}\n`;
}

export function formatCatalogDetails(notice: ApplicationNoticeDetails): string {
  const lines = [
    `${notice.organization} — ${notice.title}`,
    `ID: ${notice.id}`,
    `Inscrições: ${notice.registrationStatus} (${notice.registrationStart ?? '?'} a ${
      notice.registrationEnd ?? '?'
    })`,
    `UF: ${notice.uf ?? '--'}`,
    `Cargos: ${notice.positions.map((position) => position.name).join(', ') || '--'}`,
    `Tags: ${notice.tags.map((tag) => tag.label).join(', ') || '--'}`,
    `Documentos: ${notice.documents.length}`,
  ];
  for (const document of notice.documents) {
    lines.push(`- [${document.status}] ${document.label}`);
  }
  const failures = notice.documents.filter(
    (document) => document.status === 'failed' || document.status === 'rejected',
  );
  if (failures.length > 0) {
    lines.push('Falhas:');
    for (const failure of failures) {
      lines.push(`- ${failure.label}: ${failure.failureCode ?? 'unknown'}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function toJsonDocument(document: ApplicationDocument): JsonDocument {
  return {
    id: document.id,
    kind: document.kind,
    label: document.label,
    originType: document.originType,
    originUrl: document.originUrl,
    finalUrl: document.finalUrl,
    status: document.status,
    failureCode: document.failureCode,
    failureDetail: document.failureDetail,
    contentSha256: document.contentSha256,
    filePath: document.filePath,
    mimeType: document.mimeType,
    byteSize: document.byteSize,
    discoveredAt: document.discoveredAt,
    downloadedAt: document.downloadedAt,
    lastAttemptAt: document.lastAttemptAt,
  };
}
