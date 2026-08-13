import { classifyNoticeTags } from '../domain/tag-classifier.js';
import type { NoticeTagRepository } from '../domain/repositories.js';
import type { TagRuleSet } from '../domain/tag.js';

export type ClassifyNoticeTagsResult = {
  noticeCount: number;
  articleTagCount: number;
  pdfTagCount: number;
  ruleVersion: string;
};

export class ClassifyNoticeTagsService {
  constructor(private readonly tags: NoticeTagRepository) {}

  classify(ruleSet: TagRuleSet): ClassifyNoticeTagsResult {
    let articleTagCount = 0;
    let pdfTagCount = 0;
    const inputs = this.tags.listTaggingInputs();
    for (const input of inputs) {
      const assignments = classifyNoticeTags(input, ruleSet);
      this.tags.replaceRuleTags(input.noticeId, assignments);
      for (const assignment of assignments) {
        if (assignment.source === 'article_rule') articleTagCount += 1;
        else if (assignment.source === 'pdf_rule') pdfTagCount += 1;
      }
    }
    return {
      noticeCount: inputs.length,
      articleTagCount,
      pdfTagCount,
      ruleVersion: ruleSet.version,
    };
  }
}
