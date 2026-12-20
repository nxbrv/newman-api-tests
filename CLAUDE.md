# CLAUDE.md

Contexto do projeto para o Claude Code (e para qualquer pessoa que chegue agora).

## O que é

Projeto de portfólio de QA: testes de API com **Postman + Newman**, integrados ao **GitHub Actions**.

O objetivo também é **aprender**. Explique as decisões de Newman (estrutura da collection, scripts, variáveis,
ambientes, reporters) quando introduzir algo novo, para que o autor consiga defender cada linha numa entrevista.

## APIs alvo

- **[ServeRest](https://github.com/ServeRest/ServeRest)** (principal, ~70%): container
  `paulogoncalvesbh/serverest:3.8.0` na porta **3100** (`npm run app:up`). Versão fixa só no `docker-compose.yml`,
  que o CI também usa. Regressão quebra o pipeline.
- **[Restful-Booker](https://restful-booker.herokuapp.com)** (~30%): tem bugs de propósito. Container
  `mwinteringham/restfulbooker`, fixado pelo **digest** (só existe a tag `latest`), na porta **3101**
  (`npm run app:up:booker`). A regressão quebra o PR. Os testes que expõem bugs ficam na pasta **Bugs**, rodam no job
  exploratório (`npm run test:bugs`), que não quebra o PR, e cada um tem issue no repositório.
- **Nunca** rode contra as instâncias públicas (`serverest.dev`, `restful-booker.herokuapp.com`): o pre-request de cada
  collection bloqueia qualquer `baseUrl`/`bookerUrl` ou URL de requisição que não seja local.
- Não use a porta 3000 no host: é de outro projeto do autor. A 3001 também está ocupada (Grafana do projeto de k6).

Comportamentos do ServeRest que surpreendem (conferidos na 3.8.0):

- Id inexistente em `GET /usuarios/:id` responde **400**, não 404. É o documentado no Swagger.
- `PUT /usuarios/:id` com id inexistente **cadastra** (201) e gera outro id, ignorando o da URL.
- `DELETE` de id inexistente responde **200** com "Nenhum registro excluído".
- O filtro `nome` busca por trecho. `email` é o filtro seguro para achar um usuário só.
- `administrador` é string (`'true'`/`'false'`), não booleano.
- Excluir produto que está em carrinho responde `idCarrinhos`. O Swagger documenta `idCarrinho`.
- Produto ou usuário que está em carrinho não pode ser excluído (400). Cancelar a compra devolve o estoque, concluir não.
- O carrinho guarda o preço do momento: mudar o preço do produto não muda o carrinho aberto.
- Nome de usuário só com espaços é aceito. Nome de produto, não.
- O token do login vale 10 minutos.
- O Swagger da versão em uso está na imagem, em `/app/docs/swagger.json`: é a fonte dos tipos e limites dos schemas.
  Ele não marca campo obrigatório nas respostas, e os nossos schemas exigem todos.

Restful-Booker (código na imagem, em `/restful-booker`; documentação em `/apidoc`):

- Guarda tudo em memória e cria 10 reservas aleatórias ao subir. Reiniciar o container zera os dados.
- Só responde se o `Accept` for exatamente `application/json`, `application/xml`, `application/x-www-form-urlencoded`
  ou `*/*`. Outro valor dá 418, e no POST a reserva é gravada mesmo assim (RB-03).
- Erros vêm em texto puro (`Forbidden`, `Not Found`), não em JSON.
- O token do `POST /auth` não expira. Basic Auth `admin:password123` também autoriza.
- Os 18 bugs conhecidos estão em `data/bugs-restful-booker.json`, com a issue de cada um.

## Comandos

```bash
npm install
npm run app:up           # sobe as duas APIs (com Podman: COMPOSE="podman compose" npm run app:up)
                         # uma só: app:up:serverest ou app:up:booker
npm test                 # test:serverest + test:dados + test:booker, com relatórios em reports/
npm run test:usuarios    # só uma pasta (+ Limpeza); também test:login, test:produtos, test:carrinhos e test:fluxo
npm run test:dados       # pasta Dados, uma vez por linha de data/campos.json
npm run test:booker      # regressão do Restful-Booker
npm run test:bugs        # pasta Bugs, comparada com o catálogo (sai 0 quando todos os bugs conhecidos reproduzem)
npm run test:ordem       # ordem aleatória (repetir: SEMENTE=123 npm run test:ordem); test:booker:ordem no Restful-Booker
npm run validar          # sintaxe e convenções das collections e do catálogo, sem subir as APIs
node scripts/montar-pagina.mjs  # monta site/ (página do GitHub Pages) a partir de reports/
npm run app:down
```

Antes de dar um trabalho como pronto: `npm run validar`, `npm test`, `npm run test:ordem`, `npm run test:booker:ordem`
e `npm run test:bugs`. Teste novo precisa ser visto **falhando** uma vez (mude o valor esperado ou simule o bug).

## Arquitetura e convenções

- `collections/<api>.postman_collection.json`: uma collection por API, uma pasta por recurso. O JSON é a fonte:
  editou no Postman, exporte em **Collection v2.1** por cima do arquivo. A URL usa a variável da API: `{{baseUrl}}`
  no ServeRest, `{{bookerUrl}}` no Restful-Booker.
- Scripts em três níveis, que rodam nesta ordem: collection → pasta → requisição.
  - Collection: trava de alvo local, contratos (JSON Schema), ajudantes `api(pm)`, testes comuns (JSON, tempo) e
    registro para limpeza.
  - Pasta: dados de apoio. Em "Usuários", cada teste recebe um usuário próprio (`usuarioId`, `usuarioEmail`...)
    e dados inéditos para cadastro (`novoNome`, `novoEmail`...). "Produtos" recebe `adminToken` e `produtoId`.
    "Carrinhos" recebe também `clienteToken` e `outroProdutoId`.
  - Requisição: só as verificações daquele caso.
- Todo teste é independente da ordem. Nunca use dados deixados por outro teste nem o usuário padrão da API.
  A exceção é a pasta **Fluxo de compra**, com variáveis próprias (`fluxo...`). O `test:ordem` não a embaralha.
- Validação de campo vai em `data/campos.json`, não em requisição nova: sem `valor`, o campo fica ausente; sem `erro`, o
  valor deve ser aceito; `gravado` é o valor esperado quando a API converte o enviado.
- Pasta nova entra no `test:serverest` ou no `test:booker` do `package.json`. O `validar` cobra.
- Restful-Booker: cada pasta recebe `token`, a própria reserva (`reservaId`, `reservaNome`, `reservaCorpo`) e `novoNome`.
  Um comportamento é verificado num lugar só: o que a API faz certo vai na regressão; o que faz errado vai na pasta
  **Bugs**, num teste que confere o **certo** e se chama `RB-NN ...`. Bug novo: requisição na pasta Bugs, issue (passos
  em `curl` rodados antes, esperado, obtido, causa, severidade) e linha em `data/bugs-restful-booker.json`.
  Reservas criadas entram em `reservasCriadas`.
- Usuário e produto criados entram em `usuariosCriados` e `produtosCriados`. A pasta **Limpeza** (sempre a última) apaga,
  nesta ordem: carrinhos (os dos usuários criados), produtos, usuários.
- Quem altera dados, ou é recusado ao tentar, confere o estado com `api(pm).testarGravado(...)` ou `testarEstoque(...)`,
  não só a resposta.
- Resposta de sucesso com dados: `testarContrato(nome)`. Recusa: `testarResposta(status, corpo)`, com o corpo exato.
- `environments/`: só o que muda entre ambientes (`baseUrl`, `bookerUrl`, `tempoMaximoMs`), com as mesmas chaves em todos.
  O ambiente vem de `AMBIENTE` (`local` por padrão).
- Código, comentários, nomes de testes, README e commits em **português**.

## Gotchas

- **Nada de `async/await` nos scripts.** No Newman 6.2.3, `pm.test` com função async aparece como ✓ antes de a
  asserção rodar, e `pm.sendRequest` não devolve promise. Use callback com `done`.
- **Erro lançado dentro de callback é engolido.** `api(pm).enviar` o transforma num teste que falha. Dentro de um
  `pm.test` com `done`, use `try/catch` + `done(erro)`, como em `testarGravado`.
- **Sempre `api(pm)`, nunca `api.`**: cada script tem o próprio `pm`. Com o `pm` de um script já terminado, a
  requisição se perde e o teste **some** do relatório sem falhar.
- `api = ...` sem `const` é de propósito: só assim fica visível nos outros scripts da requisição.
- `pm.execution.skipRequest()` sozinho deixaria o pipeline verde sem testar nada. Registre antes um teste que falha.
- **O reporter `junit` só guarda a última iteração** quando há `pm.sendRequest` nos scripts. Por isso `test:dados` usa
  `scripts/testar-dados.mjs`, que gera o próprio JUnit.
- O `validar` barra as três primeiras armadilhas.
- **`data` é global do sandbox** (dados da iteração): `const data` num script dá SyntaxError e derruba o `api`.

## CI/CD

- `.github/workflows/api-tests.yml`: PR, push na `main` e manual. Três jobs em paralelo:
  - **ServeRest**: valida as collections → sobe o ServeRest → testes → orientados a dados → ordem aleatória → check
    JUnit + artifact `serverest-reports`.
  - **Restful-Booker**: sobe a API → regressão → ordem aleatória → check JUnit + artifact `restful-booker-reports`.
  - **Restful-Booker — caça a bugs**: `continue-on-error`. Roda `test:bugs`, publica a tabela no resumo da execução e
    o artifact `restful-booker-bugs`. Fica vermelho só quando algo muda em relação ao catálogo.
  - **Página de relatórios (prévia)**: fora da `main`, depois dos três, mesmo com falha. Junta os artifacts e roda
    `montar-pagina.mjs`, sem histórico.
  - **Publicar no GitHub Pages**: só na `main` (o ambiente `github-pages` também só aceita a `main`). Monta e publica
    no mesmo job, numa fila só (`pages-main`): lê o `historico.json` publicado e acrescenta a execução. Com três
    execuções seguidas, a do meio é cancelada na fila e fica fora do histórico (limite do GitHub, documentado).
- Página: https://nxbrv.github.io/newman-api-tests/. Suíte sem relatório nunca aparece como sucesso, e falha ao ler o
  histórico interrompe a publicação (404 é a primeira publicação). A ordem aleatória entra pela
  `reports/<collection>-ordem.json`, que o `ordem-aleatoria.mjs` grava.

## Fluxo de trabalho

Uma branch `feat/fase-N-...` por fase, com PR. O autor revisa e faz o merge. O Claude entra como coautor nos commits.

## Roadmap

- [x] Fase 1: fundação, CRUD de usuários e pipeline no PR
- [x] Fase 2: cobertura completa do ServeRest (login, produtos, carrinhos, negativos, JSON Schema)
- [x] Fase 3: fluxo de ponta a ponta e testes data-driven
- [x] Fase 4: Restful-Booker, caça a bugs, issues e job exploratório
- [x] Fase 5: relatórios no GitHub Pages e análise no README
