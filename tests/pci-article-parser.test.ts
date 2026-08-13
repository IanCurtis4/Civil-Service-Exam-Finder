import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { parsePciArticle } from '../src/infrastructure/pci/article-parser.js';

function loadFixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./fixtures/articles/${name}`, import.meta.url)),
    'utf8',
  );
}

describe('parsePciArticle', () => {
  it('extracts a scoped article with external official and document links', () => {
    const parsed = parsePciArticle(
      loadFixture('layout-article.html'),
      'https://www.pciconcursos.com.br/noticias/prefeitura-abre-concurso',
    );

    expect(parsed).toEqual({
      title: 'Prefeitura abre concurso',
      plainText:
        'Prefeitura abre concurso São oferecidas vagas para Analista. Página oficial Edital de abertura',
      publishedAt: '2026-08-10T09:00:00-03:00',
      officialUrl: 'https://prefeitura.example.gov.br/concurso',
      documentCandidates: [
        {
          url: 'https://banca.example.org/edital-01.pdf',
          label: 'Edital de abertura',
        },
      ],
      pciProtectedDocumentLabels: [],
    });
  });

  it('uses itemprop article body and excludes scoped non-content elements', () => {
    const parsed = parsePciArticle(
      loadFixture('layout-itemprop.html'),
      'https://www.pciconcursos.com.br/noticias/autarquia-retificacao',
    );

    expect(parsed.title).toBe('Autarquia publica retificação');
    expect(parsed.plainText).toContain('O prazo foi atualizado.');
    expect(parsed.plainText).not.toContain('Publicidade');
    expect(parsed.publishedAt).toBe('2026-08-09');
    expect(parsed.officialUrl).toBe('https://autarquia.example.gov.br/');
    expect(parsed.documentCandidates).toEqual([
      {
        url: 'https://autarquia.example.gov.br/documentos/retificacao.pdf',
        label: 'Retificação',
      },
    ]);
    expect(parsed.pciProtectedDocumentLabels).toEqual([]);
  });

  it('falls back to a dedicated news container and resolves relative document links', () => {
    const parsed = parsePciArticle(
      loadFixture('layout-fallback.html'),
      'https://www.pciconcursos.com.br/noticias/selecao-simplificada',
    );

    expect(parsed).toEqual({
      title: 'Seleção simplificada',
      plainText:
        'Publicado hoje Cadastro de reserva para diversos cargos. Instituto responsável Anexo: cronograma',
      publishedAt: '2026-08-08',
      officialUrl: 'https://instituto.example.org/processo',
      documentCandidates: [
        {
          url: 'https://www.pciconcursos.com.br/arquivos/anexo-cronograma.pdf',
          label: 'Anexo: cronograma',
        },
      ],
      pciProtectedDocumentLabels: [],
    });
  });
});
