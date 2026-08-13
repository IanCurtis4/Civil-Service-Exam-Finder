# Mini handoff — T19: política central de acesso e `robots.txt`

Data: 13/08/2026

## Entrega

- Criado `AccessPolicyHttpClient`, a camada única usada pela prévia de sementes
  e pelos fluxos automáticos de página oficial e PDF. Antes de cada destino ela
  valida URL/host/IP público, usa DNS fixado na conexão e consulta `robots.txt`
  com o User-Agent identificável da aplicação.
- A política é verificada novamente em todo redirecionamento. Respostas válidas
  de `robots.txt` ficam em cache por no máximo cinco minutos; erro temporário,
  redirecionamento, conteúdo inválido ou excesso de bytes falha de forma
  conservadora e não é cacheado.
- Rota proibida na prévia altera a semente para `blocked_by_robots`; uma
  semente nesse estado não executa nova prévia e não há alternativa de força.
- O capturador restrito de artigos do PCI também passou a expirar sua política
  após cinco minutos, sem manter permissão vencida entre capturas.
- A migração `010-access-policy-audit` adiciona `access_policy_audits`, que
  preserva URL, origem, tipo de recurso, regra, data e resultado da decisão.
  A fachada da aplicação encaminha essa auditoria para as prévias e downloads.
- Permanecem ativos os limites por streaming, timeout, concorrência, intervalo
  por origem, validação de tipo de conteúdo, escrita atômica e defesa contra
  SSRF/DNS rebinding já aplicados nas tarefas anteriores.

## Regressões

- Regras específicas de allow/disallow, wildcard de caminho e User-Agent real.
- Redirecionamento entre origens, com reavaliação e bloqueio no destino.
- `robots.txt` indisponível sem cache de falha, seguido de nova tentativa.
- Expiração da cache e mudança de política entre sincronizações.
- Persistência da trilha de auditoria e mudança da semente para
  `blocked_by_robots`.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 120 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # 010-access-policy-audit aplicada
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/http/access-policy-client.ts`
- `src/infrastructure/documents/safe-pdf.ts`
- `src/infrastructure/seeds/seed-preview.ts`
- `src/application/manage-seeds.ts`
- `src/infrastructure/sqlite/migrations/010-access-policy-audit.ts`
- `tests/access-policy.test.ts`
