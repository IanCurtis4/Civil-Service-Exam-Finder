# Handoff — T10: extração de texto de PDF

Data: 12/08/2026

## Entregue

- Adicionada a migração `004-document-text-extractions`, com uma extração por
  documento e versão do extrator. Cada registro guarda estado, texto, SHA-256
  do texto, número de páginas e data da extração.
- Implementado `PdfTextExtractor` com `pdfjs-dist` 4.10.38. Ele lê somente o
  arquivo PDF local e extrai sua camada textual; não baixa documentos e não
  envia conteúdo para serviço externo.
- PDFs sem itens de texto são persistidos como `needs_ocr`, com texto e hash
  nulos. OCR continua explicitamente fora do escopo.
- Implementado o caso de uso idempotente `ExtractDocumentTextService`: a mesma
  versão do extrator não processa novamente um documento; uma versão nova cria
  uma nova extração. Arquivo ilegível é isolado no resultado e não interrompe o
  lote nem gera registro incompleto.
- Adicionado `exam-finder extract-text`, que processa os PDFs baixados já
  presentes em `data/documents/` e retorna JSON com elegíveis, extraídos,
  `needsOcrCount`, falhas e versão do extrator.
- Atualizados README e guia de operação.

## Testes adicionados

`tests/document-text-extraction.test.ts` cobre:

- PDF textual com hash SHA-256 determinístico;
- PDF sem camada textual marcado como `needs_ocr`;
- persistência da versão, hash e número de páginas;
- idempotência na mesma versão;
- falha isolada de PDF corrompido.

Também foi atualizada a asserção de esquema SQLite e o smoke test de ajuda da
CLI.

## Validação executada

Todos passaram:

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 69 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # aplicada 004-document-text-extractions
npm run cli -- extract-text  # smoke isolado: 0 elegíveis, sem falhas
npm audit --audit-level=high # 0 vulnerabilities
```

## Principais arquivos

- `src/infrastructure/documents/pdf-text-extractor.ts`
- `src/application/extract-document-text.ts`
- `src/infrastructure/sqlite/migrations/004-document-text-extractions.ts`
- `src/infrastructure/sqlite/repositories.ts`
- `src/cli.ts`
- `tests/document-text-extraction.test.ts`
