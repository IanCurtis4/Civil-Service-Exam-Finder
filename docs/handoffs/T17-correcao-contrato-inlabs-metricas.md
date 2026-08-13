# Mini handoff — T17: contrato INLABS e métricas confiáveis

Data: 13/08/2026

## Correções aplicadas

- A fixture DOU foi substituída por um recorte anonimizado da estrutura XML real
  publicada pelo INLABS: atributos `id`, `name`, `artCategory`, `pdfPage`,
  `pubDate="DD/MM/AAAA"` e conteúdo em `body/Identifica`, `body/Ementa` e
  `body/Texto`.
- O adaptador agora prioriza o ID estável `article@id`, usa `artCategory` como
  órgão, `pdfPage` como origem oficial, converte a data brasileira e extrai texto
  de `Texto` (inclusive quando seu CDATA contém HTML).
- As variações já aceitas continuam apenas como fallback de compatibilidade.
- Mapeamento/validação e persistência foram separados. Falha de SQLite passa a
  produzir `persistence_error`, sem incrementar `parserFailureCount` nem reduzir
  `parserCoverage`.

## Regressões

- Contrato `dou-inlabs-v1` contra o XML anonimizado;
- mapeamento de URL com entidades XML, órgão hierárquico, data brasileira e
  conteúdo do `body`;
- artigo sem `pdfPage` é `invalid_record`;
- erro de repositório em artigo válido é `persistence_error`, com duas entradas
  parseadas e nenhuma quebra de parser registrada.

## Validação executada

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 98 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/infrastructure/dou/discovery.ts`
- `src/application/import-dou-discovery.ts`
- `tests/fixtures/dou/v1/edition.xml`
- `tests/dou-discovery.test.ts`
