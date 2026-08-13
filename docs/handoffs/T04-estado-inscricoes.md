# Handoff — T04 concluída

## Entregáveis

- Serviço puro `src/domain/registration-status.ts`.
- `calculateRegistrationStatus(start, end, today)` calcula:
  - `upcoming` quando o início é posterior a hoje;
  - `open` quando o intervalo inclusivo contém hoje;
  - `closed` quando o fim é anterior a hoje;
  - `unknown` para data ausente, formato/calendário inválido ou intervalo invertido.
- `getTodayInTimeZone` usa `Intl.DateTimeFormat` com padrão `America/Sao_Paulo`.
- `calculateRegistrationStatusAt` recebe relógio e fuso injetáveis, sem depender do relógio real nos testes.
- O mapeamento PCI agora calcula `registration_status` e continua armazenando `source_open_flag` separadamente.

## Evidência principal

A fixture de inscrição futura (`900002`) mantém `source_open_flag = true`, mas é persistida como `registration_status = upcoming` para a data injetada `2026-08-11`. Logo, o booleano da fonte não é usado como filtro local.

## Testes

- Tabela de casos: futuro, abertura no dia, fechamento no dia, período de um dia, encerrado, datas ausentes, datas inválidas e intervalo invertido.
- Virada de dia no fuso de São Paulo: `2026-08-12T02:59:59Z` ainda é `2026-08-11`; a partir de `03:00:00Z`, é `2026-08-12`.
- Relógio injetável e integração com a fixture PCI.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 31 testes aprovados; 1 teste de rede opt-in ignorado no fluxo padrão
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm run cli -- db migrate`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Próxima tarefa

T05 — Captura e parsing da notícia. O status local já estará disponível no catálogo quando a futura orquestração de sincronização conectar descoberta e captura.
