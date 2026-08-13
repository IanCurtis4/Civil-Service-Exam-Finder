# Mini handoff — T21: adaptadores-piloto de fomento e pós-graduação

Data: 13/08/2026

## Entrega

- Criado `pilot list` e `pilot preview <faperj|finep> --dry-run` como casos de
  uso de aplicação, sem promover os pilotos a fontes padrão nem registrar uma
  semente permanente.
- O piloto FAPERJ usa a página anual oficial de editais/chamadas
  `https://www.faperj.br/?id=28.5.7`. Ele delega a prévia ao
  `SeedPreviewService`, portanto consulta o `robots.txt` atual antes da página
  em cada execução da CLI e conserva as proteções de IP público fixado,
  allowlist, timeout, limite de bytes, intervalo e concorrência. Se a política
  vedar a rota, responde `blocked_by_robots` sem buscar a página anual.
- FINEP está explicitamente `blocked_by_robots` sem qualquer requisição de
  coleta. A observação de 13/08/2026 de
  `https://www.finep.gov.br/robots.txt` retornou `Disallow: /`. A saída orienta
  API/feed oficial documentado, autorização expressa ou semente `manual` com
  URLs legitimamente fornecidas pelo usuário.
- A saída de prévia mede candidatos, itens filtrados, candidatos/documentos
  vinculados, cobertura documental e itens bloqueados. Precisão e falsos
  positivos são calculados a partir de arquivo opcional `--reviews`, que aceita
  apenas URLs da mesma prévia; sem revisão humana, precisão é `null` e a saída
  explicita a pendência. Isso evita transformar heurística em métrica alegada.
- Adicionados teste de contrato FAPERJ com recorte local dos links de edital em
  `div.tamanho-fonte` e fixture genérica de seleção de mestrado/doutorado,
  sem rede nem universidade específica. O contrato cobre item relevante,
  resultado filtrado e URLs de PDF associadas.

## Regressões

- FAPERJ consulta `robots.txt` antes da página anual e não faz download de PDF.
- Uma alteração de `robots.txt` para `Disallow: /` bloqueia a prévia antes da
  página anual.
- FINEP retorna bloqueada e mantém contador de requisições em zero.
- Fixture de pós-graduação mantém apenas mestrado/doutorado relevantes e expõe
  o PDF associado.
- Métricas não atribuem precisão a candidatos ainda não revisados.

## Checagem controlada de fontes

- Em 13/08/2026, `pilot preview faperj --dry-run` consultou primeiro
  `https://www.faperj.br/robots.txt` e depois apenas a página anual permitida.
  A prévia retornou `ready`, 37 candidatos leves, 70 itens filtrados e cobertura
  documental de `1`; nenhum PDF foi baixado. A amostra ainda precisa de revisão
  humana antes de qualquer promoção.
- No mesmo dia, `pilot preview finep --dry-run` retornou
  `blocked_by_robots`, com `blockedItemCount: 1` e `candidateCount: 0`, sem
  chamada de coleta à FINEP.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 133 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # banco já atualizado
npm audit --audit-level=high # 0 vulnerabilities
```

## Arquivos principais

- `src/application/pilot-sources.ts`
- `src/domain/pilot-source.ts`
- `src/infrastructure/pilots/faperj.ts`
- `src/infrastructure/pilots/finep.ts`
- `tests/pilot-sources.test.ts`
