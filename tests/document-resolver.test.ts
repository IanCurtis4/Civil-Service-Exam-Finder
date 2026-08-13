import { describe, expect, it } from 'vitest';

import { DocumentResolver } from '../src/application/resolve-documents.js';
import type { ParsedArticle } from '../src/domain/article.js';
import type { DocumentInput } from '../src/domain/document.js';
import type { DocumentRepository } from '../src/domain/repositories.js';
import type { SafePdfDownloader } from '../src/infrastructure/documents/safe-pdf.js';

const baseArticle: ParsedArticle = {
  title: 'Notícia',
  plainText: 'Conteúdo',
  publishedAt: null,
  officialUrl: null,
  documentCandidates: [],
  pciProtectedDocumentLabels: [],
};

describe('DocumentResolver', () => {
  it('does not send a direct PCI candidate to the downloader', async () => {
    const saved: DocumentInput[] = [];
    const repository: DocumentRepository = {
      save: (document) => {
        saved.push(document);
        return { id: 'document-001', inserted: true, transitioned: false };
      },
      listByNoticeId: () => [],
      listRetryable: () => [],
      updateRetryAttempt: () => undefined,
    };
    const downloader = {
      download: async () => {
        throw new Error('o downloader não deveria receber URL do PCI');
      },
      fetchOfficialPage: async () => '',
    } as unknown as SafePdfDownloader;
    const resolver = new DocumentResolver(
      repository,
      downloader,
      undefined,
      () => new Date('2026-08-12T00:00:00.000Z'),
    );

    await resolver.resolve('notice-001', {
      ...baseArticle,
      documentCandidates: [
        {
          url: 'https://subdominio.pciconcursos.com.br/pdf/protegido.pdf',
          label: 'Edital protegido',
        },
      ],
    });

    expect(saved).toEqual([
      expect.objectContaining({
        status: 'pending_manual',
        failureCode: 'pci_protected_document',
        label: 'Edital protegido',
      }),
    ]);
  });
});
