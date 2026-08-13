# Handoff — T14: API de aplicação reutilizável

Data: 12/08/2026

## Entregue

- Criada `ExamFinderApplication`, a fachada local que encapsula abertura,
  migração e fechamento do SQLite. A interface pública não recebe conexão,
  SQL ou repositórios.
- Consolidada a API tipada para listar/detalhar concursos, gerir perfis,
  sincronizar, repetir documentos, importar PDF manual, extrair texto,
  classificar tags e pré-visualizar/aplicar a limpeza de cache.
- Criados DTOs explícitos para resumo e detalhe de concurso, cargos,
  documentos e tags. O DTO de detalhe remove o `noticeId` interno dos
  documentos/tags, preservando apenas dados úteis à interface.
- A CLI foi migrada para consumir exclusivamente a fachada nas operações de
  aplicação. `db migrate` usa a função de manutenção isolada
  `migrateApplication`.
- A API e seus DTOs são exportados por `src/index.ts` e documentados no README.

## Cobertura

- Inicialização automática do armazenamento pela fachada;
- leitura de lista/detalhe de catálogo por DTO;
- ciclo de vida de perfis pela interface pública;
- rejeição de fonte de sincronização não suportada antes de operação remota;
- regressões existentes da CLI, agora passando pela fachada.

## Revalidação após comentário do Sol

- Corrigido o DTO de documento: ele passou de spread do `StoredDocument` para
  mapeamento explícito de todas as propriedades públicas.
- `noticeId` não é mais exposto por `getNotice()` em tempo de execução.
- Adicionado teste com documento persistido de verdade, verificando os campos
  públicos e a ausência de `noticeId`.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 84 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/application/exam-finder-application.ts`
- `src/cli.ts`
- `src/index.ts`
- `src/presentation/catalog-output.ts`
- `tests/exam-finder-application.test.ts`
- `README.md`
