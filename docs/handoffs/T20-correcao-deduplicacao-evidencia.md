# Mini handoff — T20: deduplicação e evidência de targeting

Data: 13/08/2026

## Correções

- A deduplicação deixou de escolher exclusivamente URL **ou** hash. O motor
  agora une candidatos que compartilham URL canônica, hash de conteúdo ou uma
  cadeia entre ambos. Assim, uma observação com URL e hash reconcilia uma fonte
  que só conhece a URL com outra que só conhece o hash.
- A união é determinística e ainda não considera título como identidade: títulos
  iguais com URLs e hashes distintos permanecem candidatos separados.
- A classificação de tipo de oportunidade passou a manter a evidência do campo
  que realmente correspondeu. Por exemplo, `mestrado` detectado somente na URL
  é registrado como `field: "url"`, com a URL original no trecho, e não como
  evidência de título.

## Regressões

- Coberto agrupamento transitivo URL → URL+hash → hash, com todas as sementes
  preservadas como proveniência em um único candidato.
- Coberto título igual com URL distinta, que permanece separado.
- Coberta oportunidade detectada na URL, com campo e trecho de evidência
  corretos.

## Validação

```text
npm run typecheck
npm run build
npm run lint
npm run format
npm run test                 # 128 passed, 1 skipped (rede opt-in)
npm run cli -- --help
npm run cli -- config
npm run cli -- db migrate    # banco ja atualizado
npm audit --audit-level=high # 0 vulnerabilities
```
