export const accessResourceTypes = [
  'listing',
  'detail',
  'document',
  'api',
  'rss',
  'sitemap',
] as const;

export type AccessResourceType = (typeof accessResourceTypes)[number];

export type AccessPolicyAuditInput = {
  url: string;
  origin: string;
  resourceType: AccessResourceType;
  rule: string;
  result: 'allowed' | 'blocked' | 'unavailable' | 'redirect';
  evaluatedAt: string;
};

export type StoredAccessPolicyAudit = AccessPolicyAuditInput & { id: string };
