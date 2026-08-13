import { describe, expect, it } from 'vitest';

import {
  canonicalizeTargetUrl,
  createTargetPreview,
  type TargetCandidateInput,
} from '../src/domain/targeting.js';
import type { InterestProfile } from '../src/domain/interest-profile.js';
import { TargetPreviewService } from '../src/application/target-preview.js';

function profile(overrides: Partial<InterestProfile['criteria']> = {}): InterestProfile {
  return {
    id: 'profile-1',
    name: 'Pos graduacao TI',
    criteria: { ufs: [], education: null, terms: [], ...overrides },
    createdAt: '2026-08-13T12:00:00.000Z',
    updatedAt: '2026-08-13T12:00:00.000Z',
  };
}

function candidate(overrides: Partial<TargetCandidateInput> = {}): TargetCandidateInput {
  return {
    seedId: 'universidade-a',
    seedName: 'Universidade Federal de Exemplo',
    title: 'Mestrado em Tecnologia da Informacao e Computacao',
    url: 'https://editais.example.edu.br/sp/mestrado?utm_source=feed&b=2&a=1#topo',
    date: '2026-08-20',
    documentUrls: ['https://editais.example.edu.br/docs/edital-mestrado.pdf'],
    ...overrides,
  };
}

describe('targeting preview', () => {
  it('combines required, optional and structured rules while preserving original evidence', () => {
    const result = createTargetPreview(
      profile({
        terms: ['ti'],
        optionalTerms: ['computacao'],
        organizations: ['universidade federal'],
        opportunityTypes: ['mestrado'],
        areas: ['tecnologia'],
        locations: ['sp'],
        deadlineStatuses: ['open'],
        documentKinds: ['edital'],
      }),
      [candidate()],
      new Date('2026-08-13T12:00:00-03:00'),
    );

    expect(result).toMatchObject({
      dryRun: true,
      summary: { matched: 1, uncertain: 0, rejected: 0, proposedDownloads: 1 },
      candidates: [
        expect.objectContaining({
          classification: 'matched',
          proposedAction: 'download',
          deadlineStatus: 'open',
          opportunityTypes: ['mestrado'],
          canonicalUrl: 'https://editais.example.edu.br/sp/mestrado?a=1&b=2',
        }),
      ],
    });
    expect(result.candidates[0]?.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rule: 'required_term',
          matchedText: 'tecnologia da informacao',
          excerpt: 'Mestrado em Tecnologia da Informacao e Computacao',
        }),
        expect.objectContaining({ rule: 'document_kind', matchedText: 'edital' }),
      ]),
    );
  });

  it('lets an exclusion reject the whole candidate even when positive terms match', () => {
    const result = createTargetPreview(
      profile({ terms: ['mestrado'], excludedTerms: ['cancelado'] }),
      [candidate({ title: 'Mestrado cancelado em Computacao' })],
    );

    expect(result.candidates[0]).toMatchObject({
      classification: 'rejected',
      proposedAction: 'do_not_download',
      evidence: [
        expect.objectContaining({
          rule: 'excluded_term',
          excerpt: 'Mestrado cancelado em Computacao',
        }),
      ],
    });
  });

  it('requires manual review for uncertain candidates and never proposes a false download', () => {
    const optionalMiss = createTargetPreview(
      profile({ terms: ['mestrado'], optionalTerms: ['doutorado'] }),
      [candidate()],
    );
    expect(optionalMiss.candidates[0]).toMatchObject({
      classification: 'uncertain',
      proposedAction: 'manual_review',
    });

    const withoutDocument = createTargetPreview(profile({ terms: ['mestrado'] }), [
      candidate({ documentUrls: [] }),
    ]);
    expect(withoutDocument.candidates[0]).toMatchObject({
      classification: 'matched',
      proposedAction: 'do_not_download',
    });
    expect(withoutDocument.summary.proposedDownloads).toBe(0);

    const ambiguousDocuments = createTargetPreview(profile({ terms: ['mestrado'] }), [
      candidate({
        documentUrls: [
          'https://editais.example.edu.br/edital-a.pdf',
          'https://editais.example.edu.br/edital-b.pdf',
        ],
      }),
    ]);
    expect(ambiguousDocuments.candidates[0]).toMatchObject({
      classification: 'uncertain',
      proposedAction: 'manual_review',
    });
  });

  it('deduplicates canonical URLs and hashes, but never merges only equal titles', () => {
    const inputs: TargetCandidateInput[] = [
      candidate(),
      candidate({
        seedId: 'universidade-b',
        seedName: 'Universidade Parceira',
        url: 'https://editais.example.edu.br/sp/mestrado?b=2&a=1',
      }),
      candidate({
        seedId: 'universidade-c',
        url: 'https://outro.example.edu.br/mestrado',
        contentHash: 'a'.repeat(64),
      }),
      candidate({
        seedId: 'universidade-d',
        url: 'https://terceiro.example.edu.br/mestrado',
        contentHash: 'A'.repeat(64),
      }),
      candidate({
        seedId: 'universidade-ponte',
        url: 'https://editais.example.edu.br/sp/mestrado?a=1&b=2',
        contentHash: 'a'.repeat(64),
      }),
      candidate({
        seedId: 'universidade-e',
        url: 'https://editais.example.edu.br/sp/mestrado-outra-chamada',
      }),
    ];

    const first = createTargetPreview(profile({ terms: ['mestrado'] }), inputs);
    const second = createTargetPreview(profile({ terms: ['mestrado'] }), inputs);

    expect(canonicalizeTargetUrl(inputs[0]!.url)).toBe(
      'https://editais.example.edu.br/sp/mestrado?a=1&b=2',
    );
    expect(first).toEqual(second);
    expect(first.candidates).toHaveLength(2);
    expect(
      first.candidates.find((item) => item.canonicalUrl.includes('/sp/mestrado?')),
    ).toMatchObject({
      sourceSeedIds: [
        'universidade-a',
        'universidade-b',
        'universidade-c',
        'universidade-d',
        'universidade-ponte',
      ],
    });
    expect(
      first.candidates.find((item) => item.canonicalUrl.includes('outra-chamada')),
    ).toBeDefined();
  });

  it('records opportunity evidence in the field that actually matched', () => {
    const url = 'https://editais.example.edu.br/mestrado/selecao';
    const result = createTargetPreview(profile({ opportunityTypes: ['mestrado'] }), [
      candidate({ title: 'Selecao de pos graduacao', url, documentUrls: [] }),
    ]);

    expect(result.candidates[0]?.evidence).toEqual(
      expect.arrayContaining([
        {
          rule: 'opportunity_type',
          field: 'url',
          matchedText: 'mestrado',
          excerpt: url,
        },
      ]),
    );
  });

  it('uses only the lightweight seed preview and never receives a downloader', async () => {
    let dryRunCalls = 0;
    const service = new TargetPreviewService(
      {
        save: () => profile(),
        findByName: () => profile({ terms: ['mestrado'] }),
        list: () => [],
        deleteByName: () => false,
      },
      {
        save: () => {
          throw new Error('nao deveria salvar');
        },
        findById: () => ({
          definition: {
            version: 'seed/v1' as const,
            id: 'manual-seed',
            name: 'Universidade Federal de Exemplo',
            type: 'manual' as const,
            items: [],
          },
          origin: 'fixture',
          state: 'active' as const,
          lastValidatedAt: null,
          validationError: null,
          createdAt: '2026-08-13T12:00:00.000Z',
          updatedAt: '2026-08-13T12:00:00.000Z',
        }),
        setState: () => {
          throw new Error('nao deveria alterar estado');
        },
      },
      {
        testDryRun: async () => {
          dryRunCalls += 1;
          return {
            seedId: 'manual-seed',
            type: 'manual',
            dryRun: true,
            fetchedUrls: [],
            candidates: [
              {
                title: 'Mestrado em Computacao',
                url: 'https://example.edu.br/mestrado',
                date: '2026-08-20',
                documentUrls: ['https://example.edu.br/edital.pdf'],
                matchedIncludePatterns: [],
              },
            ],
            skippedCount: 0,
            warnings: [],
          };
        },
      },
    );

    await expect(service.preview('Pos graduacao TI', 'manual-seed')).resolves.toMatchObject({
      summary: { proposedDownloads: 1 },
    });
    expect(dryRunCalls).toBe(1);
  });
});
