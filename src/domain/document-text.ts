export const documentTextExtractionStatuses = ['extracted', 'needs_ocr'] as const;
export type DocumentTextExtractionStatus = (typeof documentTextExtractionStatuses)[number];

export type DocumentTextExtractionInput = {
  documentId: string;
  extractorVersion: string;
  status: DocumentTextExtractionStatus;
  plainText: string | null;
  textSha256: string | null;
  pageCount: number;
  extractedAt: string;
};

export type StoredDocumentTextExtraction = DocumentTextExtractionInput;
