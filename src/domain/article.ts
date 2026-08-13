export type ArticleDocumentCandidate = {
  url: string;
  label: string;
};

export type ParsedArticle = {
  title: string | null;
  plainText: string;
  publishedAt: string | null;
  officialUrl: string | null;
  documentCandidates: ArticleDocumentCandidate[];
  pciProtectedDocumentLabels: string[];
};

export type ArticleSnapshotInput = {
  id?: string;
  noticeId: string;
  url: string;
  contentSha256: string;
  htmlPath: string;
  plainText: string;
  publishedAt: string | null;
  fetchedAt: string;
  httpStatus: number;
};

export type ArchivedHtml = {
  contentSha256: string;
  relativePath: string;
};
