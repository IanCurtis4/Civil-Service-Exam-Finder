import { load } from 'cheerio';

import type { ArticleDocumentCandidate, ParsedArticle } from '../../domain/article.js';

const documentKeyword = /\b(edital|retifica(?:ção|cao)|anexo)\b/i;

function cleanText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function toAbsoluteHttpUrl(value: string, baseUrl: string): string | null {
  try {
    const url = new URL(value, baseUrl);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function selectArticleRoot(html: string) {
  const $ = load(html);
  const selectors = [
    'article[itemprop="articleBody"]',
    'article.noticia',
    'article.news-article',
    'main article',
    '#noticia',
    '.noticia-conteudo',
  ];
  const root = selectors
    .map((selector) => $(selector).first())
    .find((candidate) => candidate.length > 0);
  return { $, root: root ?? $('body').first() };
}

export function parsePciArticle(html: string, articleUrl: string): ParsedArticle {
  const { $, root } = selectArticleRoot(html);
  const content = root.clone();
  content
    .find('script, style, noscript, nav, aside, footer, .share, .ads, .advertisement')
    .remove();

  const title = cleanText(
    content.find('h1').first().text() || $('meta[property="og:title"]').attr('content') || '',
  );
  const publishedAt =
    content.find('time[datetime]').first().attr('datetime') ??
    content.find('[data-published-at]').first().attr('data-published-at') ??
    $('meta[property="article:published_time"]').attr('content') ??
    null;

  const links: Array<{ url: string; label: string }> = [];
  content.find('a[href]').each((_index, element) => {
    const href = $(element).attr('href');
    if (href === undefined) {
      return;
    }
    const url = toAbsoluteHttpUrl(href, articleUrl);
    if (url !== null) {
      links.push({ url, label: cleanText($(element).text()) });
    }
  });

  const officialUrl =
    links.find((link) => new URL(link.url).hostname !== 'www.pciconcursos.com.br')?.url ?? null;
  const candidatesByUrl = new Map<string, ArticleDocumentCandidate>();
  for (const link of links) {
    if (documentKeyword.test(`${link.label} ${link.url}`)) {
      candidatesByUrl.set(link.url, link);
    }
  }
  const pciProtectedDocumentLabels = $('a.edital-pdf-link')
    .map((_index, element) => cleanText($(element).attr('title') || $(element).text()))
    .get()
    .filter((label) => label.length > 0);

  return {
    title: title || null,
    plainText: cleanText(content.text()),
    publishedAt,
    officialUrl,
    documentCandidates: [...candidatesByUrl.values()],
    pciProtectedDocumentLabels,
  };
}
