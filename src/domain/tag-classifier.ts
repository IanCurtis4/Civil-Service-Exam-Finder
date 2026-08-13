import type { NoticeTagAssignment, TagRule, TagRuleSet, TaggingInput } from './tag.js';

type NormalizedText = {
  value: string;
  original: string;
  originalIndexes: number[];
};

export function normalizeTagText(value: string): string {
  return [...value]
    .map((character) =>
      character
        .normalize('NFD')
        .replace(/\p{Mark}/gu, '')
        .toLowerCase(),
    )
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeWithIndexes(value: string): NormalizedText {
  let normalized = '';
  const originalIndexes: number[] = [];
  let offset = 0;
  let previousWasWhitespace = false;
  for (const character of value) {
    const normalizedCharacter = character
      .normalize('NFD')
      .replace(/\p{Mark}/gu, '')
      .toLowerCase();
    for (const emittedCharacter of normalizedCharacter) {
      if (/\s/u.test(emittedCharacter)) {
        if (!previousWasWhitespace && normalized !== '') {
          normalized += ' ';
          originalIndexes.push(offset);
        }
        previousWasWhitespace = true;
        continue;
      }
      normalized += emittedCharacter;
      originalIndexes.push(offset);
      previousWasWhitespace = false;
    }
    offset += character.length;
  }
  if (normalized.endsWith(' ')) {
    normalized = normalized.slice(0, -1);
    originalIndexes.pop();
  }
  return { value: normalized, original: value, originalIndexes };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMatch(text: NormalizedText, term: string): { start: number; end: number } | null {
  const normalizedTerm = normalizeTagText(term);
  if (normalizedTerm === '') return null;
  const expression = new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRegExp(normalizedTerm)}(?![\\p{L}\\p{N}])`,
    'u',
  );
  const match = expression.exec(text.value);
  if (match?.index === undefined) return null;
  return { start: match.index, end: match.index + match[0].length };
}

function hasAnyMatch(text: NormalizedText, terms: readonly string[]): boolean {
  return terms.some((term) => findMatch(text, term) !== null);
}

function evidenceFor(text: NormalizedText, match: { start: number; end: number }): string {
  const originalStart = text.originalIndexes[match.start] ?? 0;
  const originalEnd =
    (text.originalIndexes[Math.max(match.end - 1, match.start)] ?? originalStart) + 1;
  const excerptStart = Math.max(0, originalStart - 60);
  const excerptEnd = Math.min(text.original.length, originalEnd + 100);
  return text.original.slice(excerptStart, excerptEnd).trim();
}

function classifyText(rule: TagRule, value: string): string | null {
  const text = normalizeWithIndexes(value);
  for (const term of [...rule.terms, ...rule.synonyms]) {
    const match = findMatch(text, term);
    if (match !== null) return evidenceFor(text, match);
  }
  return null;
}

function assignment(
  noticeId: string,
  rule: TagRule,
  source: NoticeTagAssignment['source'],
  evidence: string,
): NoticeTagAssignment {
  return {
    noticeId,
    slug: rule.slug,
    label: rule.label,
    category: rule.category,
    ruleVersion: rule.ruleVersion,
    source,
    confidence: rule.confidence,
    evidence,
  };
}

export function classifyNoticeTags(input: TaggingInput, rules: TagRuleSet): NoticeTagAssignment[] {
  const result: NoticeTagAssignment[] = [];
  for (const rule of rules.rules) {
    const hasExclusion = [...input.articleTexts, ...input.pdfTexts].some((value) =>
      hasAnyMatch(normalizeWithIndexes(value), rule.exclusions),
    );
    if (hasExclusion) continue;
    const articleEvidence = input.articleTexts
      .map((text) => classifyText(rule, text))
      .find((evidence): evidence is string => evidence !== null);
    if (articleEvidence !== undefined) {
      result.push(assignment(input.noticeId, rule, 'article_rule', articleEvidence));
      continue;
    }
    const pdfEvidence = input.pdfTexts
      .map((text) => classifyText(rule, text))
      .find((evidence): evidence is string => evidence !== null);
    if (pdfEvidence !== undefined) {
      result.push(assignment(input.noticeId, rule, 'pdf_rule', pdfEvidence));
    }
  }
  return result;
}
