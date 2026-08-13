import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';

import type { NoticeUpsertInput } from '../../domain/catalog.js';
import type { DiscoveredNotice } from '../../domain/discovery.js';

export const DOU_SOURCE_ID = 'dou';
export const DOU_SOURCE_NAME = 'Diário Oficial da União (INLABS)';
export const DOU_SOURCE_BASE_URL = 'https://www.in.gov.br/';

export type DouEdition = {
  articles: unknown[];
};

type DouArticle = {
  externalId: string;
  title: string;
  organization: string;
  summary: string | null;
  publishedAt: string | null;
  url: string;
  body: string;
  raw: Record<string, string | null>;
};

/** Parses an INLABS-compatible XML edition without fetching it. */
export function parseDouEdition(xml: string): DouEdition {
  if (xml.trim() === '') throw new Error('Edição XML do DOU vazia.');
  const $ = cheerio.load(xml, { xmlMode: true });
  const articles = $('article, Article')
    .toArray()
    .map((element) => {
      const node = $(element);
      const externalId = firstNonEmpty(
        node.attr('id'),
        node.attr('idOficio'),
        node.attr('idMateria'),
        node.attr('id_materia'),
      );
      const title = firstNonEmpty(
        textOf(node, 'body > Identifica, body > identifica, identifica, titulo, title'),
        node.attr('name'),
        node.attr('artType'),
      );
      const organization = firstNonEmpty(
        node.attr('artCategory'),
        textOf(node, 'body > Orgao, body > orgao, orgao, orgaoSuperior'),
        node.attr('name'),
      );
      const url = firstNonEmpty(
        node.attr('pdfPage'),
        node.attr('url'),
        node.attr('pdfUrl'),
        node.find('url, link').first().text().trim(),
      );
      return {
        externalId,
        title,
        organization,
        summary: textOf(node, 'body > Ementa, body > ementa, ementa, resumo, summary'),
        publishedAt: normalizeDate(
          firstNonEmpty(node.attr('pubDate'), node.attr('pub_date'), node.attr('data')),
        ),
        url,
        body: plainTextFromTexto(textOf(node, 'body > Texto, body > texto, texto, text')),
        raw: {
          id: externalId,
          name: node.attr('name') ?? null,
          artCategory: node.attr('artCategory') ?? null,
          pdfPage: node.attr('pdfPage') ?? null,
          pubDate: node.attr('pubDate') ?? null,
          identifica: textOf(node, 'body > Identifica, body > identifica, identifica'),
          ementa: textOf(node, 'body > Ementa, body > ementa, ementa'),
          texto: textOf(node, 'body > Texto, body > texto, texto, text'),
        },
      };
    });
  if (articles.length === 0) throw new Error('Edição XML do DOU não contém artigos.');
  return { articles };
}

export function mapDouArticle(value: unknown, seenAt: string): DiscoveredNotice {
  const article = assertDouArticle(value);
  const notice: NoticeUpsertInput = {
    sourceId: DOU_SOURCE_ID,
    externalId: article.externalId,
    organization: article.organization,
    title: article.title,
    summary: article.summary ?? (article.body === '' ? null : article.body.slice(0, 500)),
    educationLevel: null,
    vacanciesSalaryRaw: null,
    region: 'NACIONAL',
    uf: null,
    registrationStart: null,
    registrationEnd: null,
    sourceOpenFlag: null,
    registrationStatus: 'unknown',
    sourceArticleUrl: article.url,
    officialUrl: article.url,
    sourceUpdatedAt: article.publishedAt,
    firstSeenAt: seenAt,
    lastSeenAt: seenAt,
    rawJson: JSON.stringify(article.raw),
    positions: [],
  };
  return { notice };
}

function textOf(node: cheerio.Cheerio<AnyNode>, selector: string): string | null {
  return firstNonEmpty(node.find(selector).first().text().replace(/\s+/g, ' ').trim());
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  return (
    values.find(
      (value): value is string => value !== null && value !== undefined && value.trim() !== '',
    ) ?? null
  );
}

function normalizeDate(value: string | null): string | null {
  if (value === null) return null;
  const iso = /^(\d{4})[-/](\d{2})[-/](\d{2})/.exec(value);
  if (iso !== null) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const brazilian = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(value);
  return brazilian === null ? null : `${brazilian[3]}-${brazilian[2]}-${brazilian[1]}`;
}

function plainTextFromTexto(value: string | null): string {
  if (value === null || value === '') return '';
  const $ = cheerio.load(value);
  $('br').replaceWith(' ');
  $('p, div, li, tr, td, th, h1, h2, h3, h4, h5, h6').each((_, element) => {
    $(element).after(' ');
  });
  return $.root().text().replace(/\s+/g, ' ').trim();
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function assertDouArticle(value: unknown): DouArticle {
  if (typeof value !== 'object' || value === null)
    throw new Error('Artigo DOU inválido após parsing.');
  const article = value as Partial<DouArticle>;
  if (
    typeof article.externalId !== 'string' ||
    typeof article.title !== 'string' ||
    typeof article.organization !== 'string' ||
    typeof article.url !== 'string' ||
    !isHttpUrl(article.url)
  ) {
    throw new Error('Artigo DOU inválido: id, título, órgão e URL HTTP são obrigatórios.');
  }
  return article as DouArticle;
}
