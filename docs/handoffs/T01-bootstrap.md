# Handoff — T01 concluída

## Entregáveis

- Projeto Node.js/TypeScript estrito com lockfile em `package-lock.json`.
- Estrutura inicial: `src/`, `tests/`, `data/`, `docs/` e `config/`.
- Scripts de qualidade: `build`, `typecheck`, `lint`, `format`, `format:write`, `test` e `cli`.
- CLI `exam-finder` com `--help`, versão e comando `config`.
- Configuração validada por Zod, com valores padrão, arquivo local opcional e sobrescritas por variáveis de ambiente.
- Testes de fumaça da CLI e de configuração.
- Instruções iniciais em `README.md`.

## Como usar

```sh
npm install
npm run cli -- --help
npm run cli -- config
```

`config/local.example.json` documenta o formato do arquivo local. `config/local.json`, `.env*` e dados de execução são ignorados pelo Git.

## Validação executada

- `npm run typecheck`
- `npm run build`
- `npm run lint`
- `npm run format`
- `npm run test` — 4 testes aprovados
- `npm run cli -- --help`
- `npm run cli -- config`
- `npm audit --audit-level=high` — 0 vulnerabilidades

## Pendência preservada para T06

Ler e cumprir `docs/pending/T06-capture-followups.md` antes de T06. Ela exige completar as evidências da amostra da T00 e incluir importação manual segura de PDF local, além do resolvedor por URL externa.

## Próxima tarefa

T02 — SQLite, migrações e repositórios. O comando `db migrate` ainda não existe; deve ser introduzido por essa tarefa sem misturar SQLite à CLI ou aos casos de uso.
