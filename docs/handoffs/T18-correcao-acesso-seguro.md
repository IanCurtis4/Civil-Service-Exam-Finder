# Mini handoff — T18: acesso seguro na prévia de sementes

Data: 13/08/2026

## Correções aplicadas

- `seed test --dry-run` agora utiliza o transporte endurecido da captura de
  documentos: valida URL HTTP(S) sem credenciais, bloqueia literais e respostas
  DNS não públicas, fixa cada conexão no IP validado, aplica timeout e limita o
  corpo por streaming.
- Antes da URL inicial, a prévia busca `robots.txt` pelo mesmo transporte,
  usando o User-Agent da aplicação. Ausência, erro, tipo de conteúdo impróprio,
  excesso de tamanho, redirecionamento ou regra proibitiva falham de modo
  conservador. A marcação persistente `blocked_by_robots` e a política para
  todas as etapas continuam no escopo completo da T19.
- Redirecionamentos da prévia são rejeitados, e cada adaptador aceita somente
  o tipo de conteúdo apropriado.
- O schema agora submete todos os seletores CSS ao parser durante `seed
validate` e `seed add`; por exemplo, `[` é recusado antes de poder ser
  persistido como `active`.

## Regressões

- Literal loopback (`127.0.0.1`) e endereço privado RFC1918 (`10.0.0.1`) não
  acionam DNS nem transporte, mesmo se incluídos maliciosamente na allowlist.
- Hostname que resolve para `10.0.0.8` é bloqueado antes de requisitar
  `robots.txt` ou a página.
- A prévia consulta `robots.txt` antes da listagem e não toca a listagem quando
  a rota é proibida.
- O teste da prévia confirma que o endereço DNS público validado é entregue ao
  transporte fixado para `robots.txt` e para a página, sem download de PDF.
- Seletor CSS malformado é rejeitado pelo mesmo parser compartilhado pelos
  comandos de validação e registro.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 108 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm run cli -- seed validate tests/fixtures/seeds/v1/valid-listing.json
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/seeds/seed-preview.ts`
- `src/infrastructure/seeds/seed-schema.ts`
- `src/infrastructure/documents/safe-pdf.ts`
- `tests/seed-registry.test.ts`
