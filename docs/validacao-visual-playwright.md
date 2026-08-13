# Verificação visual da GUI com Playwright

Esta suíte substitui a dependência de uma inspeção informal pelo navegador
integrado. Ela abre a aplicação em um Chromium controlado pelo projeto, exercita
os fluxos críticos e compara o resultado com imagens previamente aprovadas.

## Preparação

Depois de `npm ci`, instale uma vez o navegador compatível com a versão fixada no
`package-lock.json`:

```sh
npm run test:visual:install
```

O download do navegador fica no cache local do Playwright e não entra no
repositório nem no pacote do aplicativo.

## Execução

```sh
npm run test:visual
npm run test:visual:headed
npm run test:visual:report
```

`test:visual` é o comando canônico e não altera referências. A execução usa um
banco SQLite temporário por teste, aplica todas as migrações, insere dados fixos,
abre o servidor em `127.0.0.1` com porta aleatória e remove o diretório ao final.
As URLs `example.test` presentes nas fixtures são somente dados: o cenário de
diagnóstico é recusado antes de qualquer acesso externo.

Os projetos são:

- `chromium-desktop`: `1440×900`;
- `chromium-estreito`: `390×844`.

Os quatro cenários cobrem dashboard, filtros, resultado vazio, detalhe do
concurso, editor de sementes, diagnóstico de seletor inválido, histórico,
rollback e autorização por perfil. Há 14 imagens de referência, uma para cada
estado relevante nas duas viewports. A suíte também reprova erro de JavaScript,
erro de console inesperado, falha de transporte e overflow horizontal.
`vitest.config.ts` restringe a suíte unitária a `tests/**/*.test.ts`, mantendo os
dois runners independentes.

## Artefatos de falha

Relatório HTML, screenshot real, diferença, vídeo e trace ficam em
`output/playwright/`, que é ignorado pelo Git. O trace pode ser aberto pelo
relatório ou diretamente:

```sh
npx playwright show-trace caminho/para/trace.zip
```

## Atualização consciente das referências

Não use atualização de snapshots para fazer uma falha desaparecer. Quando uma
mudança visual for intencional:

1. execute `npm run test:visual:update`;
2. revise todas as imagens alteradas em `e2e/__screenshots__/`;
3. confirme desktop e janela estreita, inclusive conteúdo abaixo da dobra;
4. execute `npm run test:visual` sem a opção de atualização;
5. inclua no review somente referências cuja mudança seja explicável.

As imagens podem variar entre sistemas operacionais, fontes e versões do
navegador. A linha de base `0.1.0` foi aprovada no Windows com o Chromium
instalado pelo Playwright; comparações de release devem usar o mesmo ambiente.
