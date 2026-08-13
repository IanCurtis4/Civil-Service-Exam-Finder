import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import type { TagRuleSet } from '../../domain/tag.js';

const tagRuleSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  label: z.string().min(1),
  category: z.string().min(1),
  terms: z.array(z.string().min(1)).min(1),
  synonyms: z.array(z.string().min(1)).default([]),
  exclusions: z.array(z.string().min(1)).default([]),
  confidence: z.number().min(0).max(1).default(1),
});

const tagRuleSetSchema = z
  .object({
    version: z.string().min(1),
    rules: z.array(tagRuleSchema).min(1),
  })
  .superRefine((ruleSet, context) => {
    const slugs = new Set<string>();
    for (const rule of ruleSet.rules) {
      if (slugs.has(rule.slug)) {
        context.addIssue({ code: 'custom', message: `Slug de tag duplicado: ${rule.slug}` });
      }
      slugs.add(rule.slug);
    }
  });

export async function loadTagRuleSet(filePath: string): Promise<TagRuleSet> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Não foi possível ler as regras de tags: ${filePath}`, { cause: error });
  }
  const parsed = tagRuleSetSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Regras de tags inválidas: ${parsed.error.message}`);
  }
  return {
    version: parsed.data.version,
    rules: parsed.data.rules.map((rule) => ({ ...rule, ruleVersion: parsed.data.version })),
  };
}
