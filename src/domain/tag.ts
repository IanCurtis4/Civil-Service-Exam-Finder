export const tagSources = ['article_rule', 'pdf_rule', 'manual'] as const;
export type TagSource = (typeof tagSources)[number];

export type TagDefinition = {
  slug: string;
  label: string;
  category: string;
  ruleVersion: string;
};

export type NoticeTagAssignment = TagDefinition & {
  noticeId: string;
  source: TagSource;
  confidence: number;
  evidence: string | null;
};

export type StoredNoticeTag = NoticeTagAssignment;

export type TagRule = TagDefinition & {
  terms: string[];
  synonyms: string[];
  exclusions: string[];
  confidence: number;
};

export type TagRuleSet = {
  version: string;
  rules: TagRule[];
};

export type TaggingInput = {
  noticeId: string;
  articleTexts: string[];
  pdfTexts: string[];
};
