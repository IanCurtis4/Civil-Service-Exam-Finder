# Handoff — T11: motor de tags determinístico

Data: 12/08/2026

## Entregue

- Criado o arquivo versionado `config/tag-rules.v1.json`. Cada regra declara
  `slug`, rótulo, categoria, termos, sinônimos, exclusões e confiança. A versão
  é persistida junto à tag.
- Implementado carregamento validado por Zod: arquivo ausente, JSON inválido,
  slug inválido, regra vazia e slugs duplicados falham com mensagem útil.
- Implementado classificador puro e determinístico. A comparação normaliza
  caixa e acentos; o trecho guardado como evidência preserva o texto original.
  Uma exclusão bloqueia a regra inteira.
- A classificação procura primeiro nos snapshots de artigo e usa texto de PDF
  apenas quando a mesma regra não encontrou evidência no artigo. Cada vínculo
  armazena tag, categoria, versão, fonte (`article_rule` ou `pdf_rule`),
  confiança e evidência.
- Implementado repositório SQLite para coletar snapshots/extrações e substituir
  somente tags automáticas de cada concurso. Tags `manual` são preservadas em
  qualquer reexecução; regras removidas não deixam tags automáticas obsoletas.
- Adicionado `exam-finder classify-tags [--rules <arquivo>]` e inclusão das tags
  em `show <id> --json` e na saída humana.

## Regras iniciais

O conjunto v1 começa pequeno e cobre as categorias previstas:

- área: TI, jurídico, saúde e educação;
- vínculo: concurso público e processo seletivo;
- escolaridade: ensino médio e superior;
- política de vagas: PCD e cotas raciais.

## Testes adicionados

`tests/tag-classification.test.ts` cobre normalização, sinônimo, exclusão,
evidência original, prioridade artigo→PDF, validação de arquivo de regras,
persistência de versão/confiança/origem, preservação de tags manuais e remoção
de tags automáticas obsoletas.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                    # 72 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate
npm run cli -- classify-tags    # smoke isolado: 0 concursos, regra v1
npm audit --audit-level=high    # 0 vulnerabilities
```

## Arquivos principais

- `config/tag-rules.v1.json`
- `src/domain/tag-classifier.ts`
- `src/application/classify-notice-tags.ts`
- `src/infrastructure/tags/tag-rule-file.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `tests/tag-classification.test.ts`
