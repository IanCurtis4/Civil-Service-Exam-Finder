import { z } from 'zod';

import type { DiscoveredNotice } from '../../domain/discovery.js';
import type { NoticeUpsertInput } from '../../domain/catalog.js';
import {
  calculateRegistrationStatusAt,
  type RegistrationStatusOptions,
} from '../../domain/registration-status.js';
import type { PciMcpClient } from './mcp-client.js';

const pciListingSchema = z
  .object({
    meta: z
      .object({
        total: z.number().int().nonnegative(),
        timestamp: z.number().int(),
        data_atual: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        filtros: z
          .object({
            regiao: z.string(),
            professores: z.boolean(),
          })
          .strict(),
      })
      .strict(),
    data: z.array(z.unknown()),
    errors: z.array(z.unknown()),
  })
  .strict();

const pciNoticeSchema = z
  .object({
    id: z.number().int().positive(),
    titulo: z.string().trim().min(1),
    cargos_resumo: z.string(),
    cargos: z.array(z.string().trim().min(1)),
    vagas_salario: z.string(),
    formacao: z.string(),
    regiao: z.string(),
    uf: z.string().trim().length(2).nullable(),
    datas: z
      .object({
        inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        texto: z.string(),
        aberto: z.boolean(),
        dias_restantes: z.number().int(),
      })
      .strict(),
    noticia: z
      .object({
        id: z.number().int().positive(),
        titulo: z.string().trim().min(1),
        link: z.url(),
        imagem: z.url(),
      })
      .strict(),
    apostila: z
      .object({
        colecao_id: z.number().int().positive(),
        produto_id: z.number().int().positive(),
        link: z.url(),
      })
      .strict()
      .nullable(),
  })
  .strict();

export type PciListing = z.infer<typeof pciListingSchema>;
export type PciNotice = z.infer<typeof pciNoticeSchema>;

export const PCI_SOURCE_ID = 'pci';
export const PCI_SOURCE_NAME = 'PCI Concursos';
export const PCI_SOURCE_BASE_URL = 'https://www.pciconcursos.com.br/';

export class PciDiscoveryAdapter {
  constructor(private readonly client: Pick<PciMcpClient, 'callTool'>) {}

  async listNotices(): Promise<unknown> {
    return this.client.callTool('listar_concursos', {});
  }
}

export function parsePciListing(value: unknown): PciListing {
  const result = pciListingSchema.safeParse(value);
  if (!result.success) {
    throw new Error(`Payload de listagem PCI inválido: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export function parsePciNotice(value: unknown): PciNotice {
  const result = pciNoticeSchema.safeParse(value);
  if (!result.success) {
    throw new Error(`Registro de concurso PCI inválido: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export function mapPciNotice(
  value: unknown,
  sourceId: string,
  seenAt: string,
  registrationStatusOptions: RegistrationStatusOptions = {},
): DiscoveredNotice {
  const pciNotice = parsePciNotice(value);
  const notice: NoticeUpsertInput = {
    sourceId,
    externalId: String(pciNotice.id),
    organization: pciNotice.titulo,
    title: pciNotice.noticia.titulo,
    summary: pciNotice.cargos_resumo || null,
    educationLevel: pciNotice.formacao || null,
    vacanciesSalaryRaw: pciNotice.vagas_salario || null,
    region: pciNotice.regiao || null,
    uf: pciNotice.uf?.toUpperCase() ?? null,
    registrationStart: pciNotice.datas.inicio,
    registrationEnd: pciNotice.datas.fim,
    sourceOpenFlag: pciNotice.datas.aberto,
    registrationStatus: calculateRegistrationStatusAt(
      pciNotice.datas.inicio,
      pciNotice.datas.fim,
      registrationStatusOptions,
    ),
    sourceArticleUrl: pciNotice.noticia.link,
    officialUrl: null,
    sourceUpdatedAt: null,
    firstSeenAt: seenAt,
    lastSeenAt: seenAt,
    rawJson: JSON.stringify(value),
    positions: pciNotice.cargos.map((name) => ({ name })),
  };

  return { notice };
}
