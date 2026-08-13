import type { PilotSourceStatus } from '../../domain/pilot-source.js';

/**
 * No request is made for this source. This status records the policy check
 * performed on 2026-08-13 and keeps FINEP out of automatic discovery until an
 * official API/feed or explicit authorization is documented.
 */
export const FINEP_PILOT_STATUS: PilotSourceStatus = {
  id: 'finep',
  name: 'FINEP',
  mode: 'blocked',
  robots: {
    enforcement: 'blocked_without_request',
    policyUrl: 'https://www.finep.gov.br/robots.txt',
    observedAt: '2026-08-13',
  },
  promotion: {
    status: 'blocked',
    reason:
      'robots.txt observado com Disallow: /. Scraping permanece desabilitado até existir API/feed oficial documentado ou autorização expressa.',
  },
  manualAlternative:
    'Use uma semente seed/v1 do tipo manual com URLs que o usuário tenha obtido legitimamente; ela não acessa o site da FINEP.',
};
