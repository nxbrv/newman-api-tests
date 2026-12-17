# Newman API Tests

[![API Tests (Newman)](https://github.com/nxbrv/newman-api-tests/actions/workflows/api-tests.yml/badge.svg)](https://github.com/nxbrv/newman-api-tests/actions/workflows/api-tests.yml)
![Postman](https://img.shields.io/badge/Postman-FF6C37?logo=postman&logoColor=white)
![Newman](https://img.shields.io/badge/Newman-6.2-FF6C37)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?logo=githubactions&logoColor=white)

Automação de testes de API com **Postman + Newman**, integrada ao **GitHub Actions**. Se uma regra da API quebrar,
o pipeline quebra junto.

**APIs alvo:**

- [ServeRest](https://github.com/ServeRest/ServeRest), uma loja virtual feita para praticar testes. Roda em
  container, local e no CI, então os testes nunca tocam na instância pública.
- [Restful-Booker](https://restful-booker.herokuapp.com), uma API com bugs de propósito, para a caça a bugs (Fase 4).

🚧 **Em construção:** as Fases 1 a 3 estão prontas: 59 casos isolados, um fluxo de compra de 15 passos e
54 linhas de validação de campos. Veja o [roadmap](#roadmap).

## Arquitetura

```mermaid
flowchart LR
    PR[Pull Request / push / manual] --> V[Validar a collection]
    V --> UP[Subir o ServeRest: compose]
    UP --> T[Newman: collection]
    T --> D[Newman: orientado a dados]
    D --> O[Newman: ordem aleatória]
    T -. requisições .-> S[(ServeRest :3100)]
    D -. requisições .-> S
    O -. requisições .-> S
    T & D --> J[JUnit: check no PR]
    T & D --> H[htmlextra: artifact]
```

## Estratégia de teste

1. **Verificar o efeito, não só a resposta.** Uma API pode responder "alterado com sucesso" sem ter gravado nada.
   Depois de cadastrar, editar ou excluir, um `GET` confere o que ficou gravado.
2. **Cada teste cria os próprios dados.** Nenhum depende do anterior, então uma falha não derruba as seguintes.
   O `npm run test:ordem` prova isso: embaralha as requisições e roda tudo de novo, também no CI.
   A única exceção é o [fluxo de compra](#fluxo-de-compra), em que a ordem é o próprio teste.
3. **Tudo o que é criado é apagado.** Cada cadastro é registrado na hora, mesmo que o teste falhe logo depois,
   e a pasta **Limpeza** apaga tudo e confirma que nada sobrou.
4. **O contrato documentado manda.** O ServeRest responde `400` para id inexistente, onde o comum seria `404`.
   O Swagger documenta `400`, então é isso que o teste espera.
5. **O formato também é contrato.** Um JSON Schema confere tipos, limites e nomes dos campos nas respostas de sucesso
   que trazem dados. Um campo que some, muda de tipo ou aparece a mais quebra o teste, mesmo em registros que o teste
   não criou.
6. **Recusar não basta: nada pode ter mudado.** Depois de um 401, 403 ou 400 que poderia alterar dados, um `GET`
   confere que os dados continuam iguais. Para duplicados, a busca é pelo nome ou email, porque por id o registro a mais
   não apareceria.
7. **Teste que nunca falhou não prova nada.** Coloquei um proxy entre o Newman e a API para simular regressões:

   | Bug simulado | Quem pegou |
   |---|---|
   | `PUT` responde 200 mas não grava | "A edição foi gravada" e "Não editar para um email já usado" |
   | `DELETE` responde 200 mas não apaga | "O usuário não existe mais" e a Limpeza |
   | API aceita email duplicado | "Não cadastrar com email já usado" |
   | Filtro por email ignorado | "Devolve só o usuário daquele email" |
   | Usuário comum recebe 403, mas o produto é gravado | "O produto não foi cadastrado" |
   | Cancelar a compra não devolve o estoque | "Estoque de "produto": 10" |
   | Carrinho recusado com 400 mesmo assim baixa o estoque | os quatro casos de recusa com 400 que conferem o estoque |
   | `preco` vira texto na lista de produtos | "Contrato: produtos" |

   Nos dois primeiros, a resposta da edição e da exclusão continuava perfeita. Quem mostrou que nada tinha mudado
   foi o `GET` de conferência. Nos casos do 403 e do estoque também: a resposta estava certa, e o efeito, errado.

## Matriz de casos

Além das verificações abaixo, toda resposta precisa ser JSON e chegar dentro do tempo máximo do ambiente.

### Login

| Caso | Requisição | Tipo | Esperado |
|---|---|---|---|
| Login com sucesso | `POST /login` | positivo | 200, o token dá acesso a uma rota protegida |
| Não entrar com senha errada | `POST /login` | negativo | 401, "Email e/ou senha inválidos" |
| Não entrar com email não cadastrado | `POST /login` | negativo | 401, a mesma mensagem da senha errada |
| Não entrar sem os campos obrigatórios | `POST /login` | negativo | 400, aponta os dois campos |

### Usuários

| Caso | Requisição | Tipo | Esperado |
|---|---|---|---|
| Listar usuários | `GET /usuarios` | positivo | 200, quantidade bate com a lista, inclui o recém-criado |
| Filtrar por email | `GET /usuarios?email=` | positivo | 200, só aquele usuário |
| Cadastrar administrador | `POST /usuarios` | positivo | 201, gravado com os dados enviados |
| Cadastrar usuário comum | `POST /usuarios` | positivo | 201, gravado como não administrador |
| Cadastrar com email já usado | `POST /usuarios` | negativo | 400, só existe o usuário original |
| Cadastrar sem os campos obrigatórios | `POST /usuarios` | negativo | 400, aponta os quatro campos, nada gravado |
| Buscar por id | `GET /usuarios/:id` | positivo | 200, dados exatos |
| Buscar id inexistente | `GET /usuarios/:id` | negativo | 400, "Usuário não encontrado" |
| Editar usuário | `PUT /usuarios/:id` | positivo | 200, edição gravada |
| Editar id inexistente | `PUT /usuarios/:id` | alternativo | 201, cadastra com um id novo |
| Editar para email já usado | `PUT /usuarios/:id` | negativo | 400, usuário continua como estava |
| Excluir usuário | `DELETE /usuarios/:id` | positivo | 200, usuário não existe mais |
| Excluir id inexistente | `DELETE /usuarios/:id` | alternativo | 200, "Nenhum registro excluído" |
| Buscar com id fora do formato | `GET /usuarios/:id` | negativo | 400, pede 16 caracteres alfanuméricos |
| Não excluir usuário com carrinho | `DELETE /usuarios/:id` | negativo | 400, usuário continua cadastrado |

### Produtos

| Caso | Requisição | Tipo | Esperado |
|---|---|---|---|
| Listar produtos | `GET /produtos` | positivo | 200, quantidade bate com a lista, inclui o recém-criado |
| Filtrar produtos por nome | `GET /produtos?nome=` | positivo | 200, só aquele produto |
| Não filtrar por preço inválido | `GET /produtos?preco=` | negativo | 400, "preco deve ser um número" |
| Buscar produto por id | `GET /produtos/:id` | positivo | 200, dados exatos |
| Buscar produto inexistente | `GET /produtos/:id` | negativo | 400, "Produto não encontrado" |
| Cadastrar produto | `POST /produtos` | positivo | 201, gravado com os dados enviados |
| Não cadastrar produto sem os campos obrigatórios | `POST /produtos` | negativo | 400, aponta os quatro campos, nada gravado |
| Não cadastrar com nome já usado | `POST /produtos` | negativo | 400, só existe o produto original |
| Não cadastrar sem token | `POST /produtos` | negativo | 401, nada gravado |
| Não cadastrar com token inválido | `POST /produtos` | negativo | 401, nada gravado |
| Não cadastrar como usuário comum | `POST /produtos` | negativo | 403, nada gravado |
| Editar produto | `PUT /produtos/:id` | positivo | 200, edição gravada |
| Editar produto inexistente cadastra um novo | `PUT /produtos/:id` | alternativo | 201, cadastra com um id novo |
| Não editar para um nome já usado | `PUT /produtos/:id` | negativo | 400, produto continua como estava |
| Não editar sem token | `PUT /produtos/:id` | negativo | 401, produto continua como estava |
| Não editar como usuário comum | `PUT /produtos/:id` | negativo | 403, produto continua como estava |
| Excluir produto | `DELETE /produtos/:id` | positivo | 200, produto não existe mais |
| Excluir produto inexistente | `DELETE /produtos/:id` | alternativo | 200, "Nenhum registro excluído" |
| Não excluir sem token | `DELETE /produtos/:id` | negativo | 401, produto continua como estava |
| Não excluir como usuário comum | `DELETE /produtos/:id` | negativo | 403, produto continua como estava |
| Não excluir produto que está em carrinho | `DELETE /produtos/:id` | negativo | 400, aponta o carrinho, estoque não muda |

### Carrinhos

| Caso | Requisição | Tipo | Esperado |
|---|---|---|---|
| Listar carrinhos | `GET /carrinhos` | positivo | 200, quantidade bate com a lista, inclui o recém-criado |
| Filtrar carrinhos por usuário | `GET /carrinhos?idUsuario=` | positivo | 200, só o carrinho daquele usuário |
| Buscar carrinho por id | `GET /carrinhos/:id` | positivo | 200, dados exatos |
| Buscar carrinho inexistente | `GET /carrinhos/:id` | negativo | 400, "Carrinho não encontrado" |
| Cadastrar carrinho com dois produtos | `POST /carrinhos` | positivo | 201, totais calculados, estoque baixado |
| Cadastrar carrinho com todo o estoque | `POST /carrinhos` | limite | 201, estoque zerado |
| Não cadastrar carrinho acima do estoque | `POST /carrinhos` | limite | 400, estoque não muda |
| Não cadastrar carrinho com quantidade zero | `POST /carrinhos` | limite | 400, sem carrinho |
| Não cadastrar carrinho vazio | `POST /carrinhos` | negativo | 400, sem carrinho |
| Não cadastrar carrinho com produto repetido | `POST /carrinhos` | negativo | 400, estoque não muda |
| Não cadastrar carrinho com produto inexistente | `POST /carrinhos` | negativo | 400, o estoque do produto válido não muda |
| Não cadastrar um segundo carrinho | `POST /carrinhos` | negativo | 400, o primeiro não muda |
| Não cadastrar carrinho sem token | `POST /carrinhos` | negativo | 401, estoque não muda |
| Concluir compra | `DELETE /carrinhos/concluir-compra` | positivo | 200, carrinho some, estoque continua baixado |
| Cancelar compra | `DELETE /carrinhos/cancelar-compra` | positivo | 200, carrinho some, estoque volta |
| Concluir compra sem ter carrinho | `DELETE /carrinhos/concluir-compra` | alternativo | 200, avisa que não havia carrinho |
| Cancelar compra sem ter carrinho | `DELETE /carrinhos/cancelar-compra` | alternativo | 200, avisa que não havia carrinho |
| Não concluir compra sem token | `DELETE /carrinhos/concluir-compra` | negativo | 401, carrinho e estoque não mudam |
| Não cancelar compra sem token | `DELETE /carrinhos/cancelar-compra` | negativo | 401, carrinho e estoque não mudam |

### Fluxo de compra

Um administrador e um cliente, do cadastro ao fim da compra. Cada passo usa o que o anterior deixou.

| Passo | Requisição | Esperado |
|---|---|---|
| 1. Administrador cria a conta | `POST /usuarios` | 201 |
| 2. Administrador entra | `POST /login` | 200, token guardado |
| 3. Administrador cadastra um produto com 5 unidades | `POST /produtos` | 201, estoque 5 |
| 4. Cliente cria a conta | `POST /usuarios` | 201 |
| 5. Cliente entra | `POST /login` | 200, token guardado |
| 6. Cliente encontra o produto pelo nome | `GET /produtos?nome=` | 200, só o produto do administrador |
| 7. Cliente põe 2 unidades no carrinho | `POST /carrinhos` | 201, total 200, estoque 3 |
| 8. Administrador não consegue excluir o produto | `DELETE /produtos/:id` | 400, o carrinho trava a exclusão, produto não muda |
| 9. Administrador aumenta o preço para 150 | `PUT /produtos/:id` | 200, preço novo gravado, o carrinho mantém o de 100 |
| 10. Cliente cancela a compra | `DELETE /carrinhos/cancelar-compra` | 200, estoque volta a 5 |
| 11. Cliente põe 3 unidades em outro carrinho | `POST /carrinhos` | 201, total 450 com o preço novo, estoque 2 |
| 12. Cliente conclui a compra | `DELETE /carrinhos/concluir-compra` | 200, estoque continua em 2 |
| 13. Administrador exclui o produto | `DELETE /produtos/:id` | 200, agora sem carrinho que impeça |
| 14. Cliente exclui a conta | `DELETE /usuarios/:id` | 200, conta não existe mais |
| 15. O token do cliente deixa de valer | `DELETE /carrinhos/cancelar-compra` | 401, o dono não existe mais |

### Validação de campos (orientada a dados)

São 54 linhas em [`data/campos.json`](data/campos.json): 7 de login, 21 de usuários e 26 de produtos. Cada linha parte de um
corpo válido e troca um campo só:

```json
{ "recurso": "produtos", "campo": "preco", "caso": "abaixo do mínimo", "valor": 0, "erro": "preco deve ser um número positivo" }
```

| Classe de valor | Exemplos |
|---|---|
| Ausente, vazio ou nulo | sem o campo, `""`, `null` |
| Tipo errado | número no nome, booleano em `administrador`, texto no preço |
| Formato inválido | email sem arroba, com dois arrobas, sem domínio completo |
| Limites | preço 0 e 1, estoque -1 e 0, 9007199254740991 e um a mais |
| Aceitos | acento e emoji no nome, nome de usuário só com espaços, número enviado como texto |

Recusa precisa trazer a mensagem exata, e um `GET` confere que nada foi gravado. Valor aceito é conferido no registro
gravado.

## Como rodar

Pré-requisitos: Node 20+ e Docker. Com Podman, prefixe os comandos do compose: `COMPOSE="podman compose" npm run app:up`.

```bash
npm install
npm run app:up          # sobe o ServeRest em http://localhost:3100
npm test                # roda tudo e gera reports/serverest.html e reports/serverest-dados.html
npm run test:login      # só uma pasta: test:login, test:usuarios, test:produtos, test:carrinhos ou test:fluxo
npm run test:dados      # só a validação de campos, uma vez por linha de data/campos.json
npm run test:ordem      # embaralha a ordem dos testes
npm run validar         # confere a collection sem subir a API
npm run app:down
```

Para explorar no Postman, importe os arquivos de `collections/` e `environments/` e escolha o ambiente
**ServeRest - local**.

| Variável | Padrão | Para quê |
|---|---|---|
| `AMBIENTE` | `local` | arquivo de `environments/` a usar (`local` ou `ci`) |
| `COMPOSE` | `docker compose` | comando de compose (ex.: `podman compose`) |
| `SEMENTE` | aleatória | repete uma ordem do `test:ordem` |

## Estrutura

```
collections/
└── serverest.postman_collection.json     # testes: uma pasta por recurso
data/
└── campos.json                           # uma linha por caso de validação de campo
environments/
├── local.postman_environment.json        # URL e tempo máximo na minha máquina
└── ci.postman_environment.json           # os mesmos, no GitHub Actions
scripts/
├── aguardar-app.mjs                      # espera a API responder
├── ordem-aleatoria.mjs                   # prova que os testes são independentes
├── testar-dados.mjs                      # roda a pasta Dados e gera o JUnit dela
└── validar-collection.mjs                # sintaxe e convenções da collection
docker-compose.yml                        # ServeRest com versão fixa (local e CI)
```

## Decisões

### Por que Newman, e não o Postman CLI?

A própria Postman [recomenda o Postman CLI](https://learning.postman.com/docs/reference/newman-cli/migrate-to-postman-cli),
que recebe os recursos novos. O Newman é open source e lê só o formato Collection v2.1. Escolhi o Newman por três
motivos:

- **Relatórios.** O [htmlextra](https://github.com/DannyDainton/newman-reporter-htmlextra) mostra cada requisição com
  corpo, resposta e asserções. O Postman CLI tem reporters próprios (`cli`, `json`, `junit`, `html`).
- **É uma biblioteca Node.** O `test:ordem` carrega a collection, embaralha e executa por código.
- **Tudo vem do `npm ci`.** A versão fica no `package-lock.json`, igual na minha máquina e no CI.

"O Postman CLI exige conta" não entrou na lista, porque
[ele roda arquivos locais sem login](https://learning.postman.com/docs/postman-cli/postman-cli-run-collection).

**Quando eu escolheria o Postman CLI:** num time que já usa o Postman na nuvem e quer os resultados lá, que precisa
do formato Collection v3 ou de suporte oficial. O custo do Newman é depender da comunidade: hoje o `npm audit` aponta vulnerabilidades
em dependências dele e do htmlextra, mesmo nas versões mais recentes. Aceito o risco porque ele só executa a minha
própria collection contra um container local.

### Estrutura da collection

- **Uma collection por API, uma pasta por recurso.** Os scripts comuns ficam num lugar só, e `--folder` roda uma parte.
- **Scripts em três níveis.** A collection cuida do que vale para tudo (trava, limpeza, tempo, formato), a pasta
  prepara os dados, e a requisição só verifica o próprio caso.
- **Trava contra alvo remoto.** Se o `baseUrl` ou a URL da requisição não for local, ela não sai e a execução falha.
  Falhar é essencial: pular os testes em silêncio deixaria o pipeline verde sem testar nada.

### Contratos (JSON Schema)

- **Os tipos e limites vêm do Swagger da versão em uso**, que está dentro da imagem do ServeRest.
- **Mas os schemas são mais rígidos que o Swagger.** Ele não marca nenhum campo de resposta como obrigatório, então,
  copiado como está, aceitaria até `{}`. Aqui todo campo é obrigatório e campo a mais reprova. O custo é que um campo
  novo na API quebra o teste. Aceito, porque a versão da API é fixa: só muda quando eu atualizar a imagem.
- **Ficam no pre-request da collection**, num lugar só. O teste chama `api(pm).testarContrato('produto')`, e um nome
  que não existe falha em vez de passar sem validar nada.
- **Erros não usam schema.** A mensagem faz parte da regra, então o teste compara o corpo exato.

**Divergência encontrada:** ao excluir um produto que está em carrinho, o Swagger documenta o campo `idCarrinho`, e a
API 3.8.0 responde `idCarrinhos`. O teste segue o que a API responde, e a descrição dele registra a diferença.

### Fluxo de ponta a ponta

- **Os testes isolados continuam sendo a base.** Eles dizem exatamente o que quebrou. O fluxo cobre o que eles não
  veem: o efeito de uma ação de um usuário sobre o outro, como o carrinho do cliente travar a exclusão pelo
  administrador.
- **Aqui a ordem importa, de propósito.** Por isso o `test:ordem` não embaralha esta pasta. O custo é que um passo que
  falha derruba os seguintes: a investigação começa pela primeira falha.

### Testes orientados a dados

- **Só onde muda o valor e não a regra.** Validação de campo é sempre a mesma verificação com outro dado, então um caso
  novo é uma linha no arquivo. Regras de negócio continuam em requisições próprias, com nome e descrição.
- **JSON, e não CSV.** Em CSV não dá para diferenciar `1`, `"1"`, `null` e campo ausente, e é justamente isso que
  estes testes verificam.
- **Um campo por vez.** Com dois campos inválidos, a recusa de um esconderia uma falha na validação do outro.

### Variáveis e ambientes

| Escopo | O que guarda | Exemplo |
|---|---|---|
| Ambiente | o que muda conforme **onde** roda | `baseUrl`, `tempoMaximoMs` |
| Collection | dados criados **durante** a execução | `usuarioId`, `adminToken`, `carrinhoId` |

O tempo máximo é maior no CI (2 s, contra 1 s local) porque o runner é compartilhado. Ele pega travamentos, e não
mede performance: para isso existe o meu projeto de [testes com k6](https://github.com/nxbrv/k6-performance-tests).

### Reporters

| Reporter | Para quem | Onde aparece |
|---|---|---|
| `cli` | quem está rodando | terminal e log do job |
| `junit` | o GitHub | check e resumo no PR |
| `htmlextra` | quem investiga uma falha | `reports/serverest.html` e `reports/serverest-dados.html`, artifact no CI |

### Armadilhas do Newman que encontrei

Três jeitos de ter um pipeline verde que não testa nada. O `npm run validar` barra os três: proíbe `async/await`,
`pm.sendRequest` fora dos ajudantes e `api.` sem passar o `pm`.

1. **`pm.test` com função `async`** aparece como ✓ antes de a asserção rodar.
2. **Erro dentro do callback de `pm.sendRequest`** é engolido: o teste some do relatório em vez de falhar. Por isso
   o ajudante `api(pm).enviar` captura o erro e registra um teste que falha.
3. **Função compartilhada que usa o `pm` de outro script:** a requisição se perde, e o teste some. Por isso os
   ajudantes recebem o `pm` de quem chama: `api(pm).criarUsuario(...)`.

A quarta não deixa o pipeline verde, mas esconde a falha no check do PR:

4. **O reporter `junit` perde iterações.** Quando os scripts usam `pm.sendRequest`, ele guarda só a última linha do
   arquivo de dados: com uma linha quebrada no meio, o Newman terminava com erro e o JUnit saía sem nenhuma falha. Por
   isso o `test:dados` usa o Newman como biblioteca e gera o próprio JUnit, com uma suíte por linha.
   O script também falha se algum teste esperado de uma linha não rodar.

## CI/CD

O [`api-tests.yml`](.github/workflows/api-tests.yml) roda em todo PR, a cada push na `main` e manualmente.

- **O CI usa o mesmo compose da máquina local**, e não um *service container*. Assim a versão do ServeRest fica num
  arquivo só.
- **A semente da ordem aleatória é o id da execução.** Se falhar, `SEMENTE=<id> npm run test:ordem` repete a ordem.
- **Sem relatório, o job falha** (`require_tests`): ausência de resultado não conta como sucesso.

## Como usei IA

Este projeto é desenvolvido em par com o [Claude Code](https://claude.com/claude-code), por isso o Claude aparece
como coautor nos commits.

- **O que ficou comigo:** o escopo, as APIs, as fases, as regras do projeto (registradas no [`CLAUDE.md`](CLAUDE.md))
  e a revisão de cada PR antes do merge.
- **O que a IA acelerou:** escrever a collection, os scripts e o workflow, sondar o comportamento real da API e
  simular regressões para confirmar que os testes falham quando deveriam.

Um objetivo do projeto também é **aprender**: o `CLAUDE.md` pede que toda decisão nova venha explicada, para que eu
consiga defender cada linha.

## Roadmap

- [x] **Fase 1:** fundação, CRUD de usuários e pipeline no PR
- [x] **Fase 2:** cobertura completa do ServeRest (login, produtos, carrinhos, negativos, JSON Schema)
- [x] **Fase 3:** fluxo de ponta a ponta e testes data-driven
- [ ] **Fase 4:** Restful-Booker, com caça a bugs, issues e job exploratório
- [ ] **Fase 5:** relatórios no GitHub Pages e análise dos resultados
