# Mini handoff — correção SSRF IPv6 da T06

## Correção aplicada

- A proteção SSRF agora classifica endereços IPv4 e IPv6 antes de requisitar qualquer recurso, tanto para literais em URLs quanto para cada endereço retornado pelo DNS.
- São recusados IPv4 não públicos e, em IPv6, `::` (unspecified), `::1` (loopback), `fc00::/7` (unique-local), `fe80::/10` (link-local), `ff00::/8` (multicast) e IPv4-mapped/IPv4-compatible quando o IPv4 incorporado não é público.
- IPv6 global unicast continua permitido. Endereços DNS ausentes ou não classificáveis como IP também são recusados de forma segura.

## Testes de regressão

Cada caso abaixo é testado como literal de URL e como resposta DNS; todos falham antes de chamar o cliente HTTP:

- `::1`, `::`, `fc00::1`, `fe80::1`, `ff02::1`
- `::ffff:127.0.0.1`, `::ffff:10.0.0.1`

Também há teste de sucesso para o IPv6 global `2001:4860:4860::8888`, como literal e como resultado DNS.

## Matriz reexecutada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 51 aprovados; 1 teste de rede opt-in ignorado
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Estado para aceite

Os bypasses IPv6 relatados foram eliminados, e a T06 está pronta para novo aceite.
