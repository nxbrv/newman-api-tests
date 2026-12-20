# Newman API Tests

[![API Tests (Newman)](https://github.com/nxbrv/newman-api-tests/actions/workflows/api-tests.yml/badge.svg)](https://github.com/nxbrv/newman-api-tests/actions/workflows/api-tests.yml)
![Postman](https://img.shields.io/badge/Postman-FF6C37?logo=postman&logoColor=white)
![Newman](https://img.shields.io/badge/Newman-6.2-FF6C37)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?logo=githubactions&logoColor=white)
[![Relatórios](https://img.shields.io/badge/relat%C3%B3rios-GitHub_Pages-222?logo=github)](https://nxbrv.github.io/newman-api-tests/)

Automação de testes de API com **Postman + Newman**, integrada ao **GitHub Actions**. Se uma regra da API quebrar,
o pipeline quebra junto. E, numa API com bugs de propósito, os testes encontram os bugs, que viram issues.

**APIs alvo:**

- [ServeRest](https://github.com/ServeRest/ServeRest), uma loja virtual feita para praticar testes. Roda em
  container, local e no CI, então os testes nunca tocam na instância pública.
- [Restful-Booker](https://restful-booker.herokuapp.com), uma API de reservas com bugs de propósito. Também roda em
  container. Os testes de regressão cobrem o que ela faz certo, e a [caça a bugs](#caça-a-bugs-restful-booker)
  encontrou 18 bugs, cada um com teste e [issue](https://github.com/nxbrv/newman-api-tests/issues?q=label%3Arestful-booker).

**Em números:** no ServeRest, 59 casos isolados, um fluxo de compra de 15 passos e 54 linhas de validação de campos.
No Restful-Booker, 19 casos de regressão e 18 bugs. São 884 verificações por execução.

📊 **[Relatórios da última execução na `main`](https://nxbrv.github.io/newman-api-tests/)**, com o histórico e a
situação de cada bug. A [análise dos resultados](#análise-dos-resultados) está mais abaixo.

## Arquitetura

```mermaid
flowchart LR
    PR[Pull Request / push / manual] --> V & B & X
    subgraph V[Job ServeRest: quebra o PR]
        direction TB
        V1[Validar as collections] --> V2[Regressão] --> V3[Orientado a dados] --> V4[Ordem aleatória]
    end
    subgraph B[Job Restful-Booker: quebra o PR]
        direction TB
        B1[Regressão] --> B2[Ordem aleatória]
    end
    subgraph X[Job caça a bugs: exploratório]
        direction TB
        X1[Pasta Bugs] --> X2[Compara com o catálogo]
    end
    V -. :3100 .-> S[(ServeRest)]
    B -. :3101 .-> R[(Restful-Booker)]
    X -. :3101 .-> R
    V & B --> J[JUnit: checks no PR]
    X --> M[Tabela dos bugs no resumo da execução]
    V & B & X --> P[Página de relatórios: prévia no PR]
    V & B & X -- só na main --> GP[Página com histórico no GitHub Pages]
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
   O Swagger documenta `400`, então é isso que o teste espera. No Restful-Booker, onde os desvios são bugs de
   propósito, cada comportamento é verificado num lugar só: o que a API faz certo vai para a regressão, e o que ela
   faz errado vira um teste que confere o certo, na pasta **Bugs** (veja a [caça a bugs](#caça-a-bugs-restful-booker)).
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

### Restful-Booker (regressão)

Cada teste recebe um token novo e a própria reserva, com nome único: os filtros da API buscam pelo nome exato, então
cada teste acha só a sua, mesmo com as 10 reservas aleatórias que a API cria ao subir.

| Caso | Requisição | Tipo | Esperado |
|---|---|---|---|
| Gerar token com as credenciais do admin | `POST /auth` | positivo | 200, token de 15 caracteres hexadecimais que autoriza uma alteração de verdade |
| Não gerar token com senha errada | `POST /auth` | negativo | sem token, com o motivo |
| Não alterar reserva sem autenticação | `PUT /booking/:id` | negativo | 403, reserva não muda |
| Não excluir reserva com token inválido | `DELETE /booking/:id` | negativo | 403, reserva continua lá |
| Alterar reserva com Basic Auth do admin | `PATCH /booking/:id` | positivo | 200, alteração gravada |
| Criar reserva | `POST /booking` | positivo | 200, contrato, resposta e registro iguais ao enviado |
| Criar reserva em XML | `POST /booking` | positivo | 200, números do XML gravados como números |
| Buscar reserva | `GET /booking/:id` | positivo | 200, contrato, todos os campos iguais ao cadastro |
| Buscar reserva em XML | `GET /booking/:id` | positivo | 200, mesma reserva em XML |
| Não encontrar reserva inexistente | `GET /booking/0` | negativo | 404 |
| Listar reservas | `GET /booking` | positivo | 200, contrato, inclui a reserva do teste |
| Filtrar por nome e sobrenome | `GET /booking?firstname=&lastname=` | positivo | só a reserva do teste |
| Filtrar por nome sem resultado | `GET /booking?firstname=` | limite | lista vazia, não 404 |
| Filtrar por checkin anterior | `GET /booking?checkin=` | positivo | só a reserva do teste |
| Filtrar por checkout na mesma data | `GET /booking?checkout=` | limite | só a reserva do teste |
| Atualizar reserva | `PUT /booking/:id` | positivo | 200, todos os campos mudam e são gravados |
| Não atualizar sem campo obrigatório | `PUT /booking/:id` | negativo | 400, reserva não muda |
| Alterar só o preço | `PATCH /booking/:id` | positivo | 200, só o preço muda |
| Excluir reserva | `DELETE /booking/:id` | positivo | a reserva some (o status é o RB-17) |

O mesmo proxy simulou 10 regressões nesta API, e todas foram pegas. Alguns exemplos:

| Bug simulado | Quem pegou |
|---|---|
| `PUT` responde 200 mas não grava | "A atualização foi gravada" |
| `DELETE` responde 201 mas não apaga | "A reserva foi excluída" e a Limpeza |
| `PUT` e `DELETE` liberados sem autenticação | os dois casos de 403, inclusive "A reserva não mudou" |
| `PATCH` muda também outro campo | "Muda só o preço" e "A alteração foi gravada" |
| Filtro por nome ignorado | os três filtros |
| `POST` deixa de devolver `additionalneeds` | "Devolve o que foi enviado" |

## Caça a bugs (Restful-Booker)

O Restful-Booker tem bugs de propósito. Li o código da imagem, sondei a API e escrevi um teste para cada desvio. O
teste confere o comportamento **correto**, então ele falha enquanto o bug existir. Cada um virou uma issue, com passo a
passo em `curl`, resposta real e a linha do código que causa o bug.

| Bug | Severidade | Issue |
|---|---|---|
| RB-01 Login com senha errada responde 200 | média | [#4](https://github.com/nxbrv/newman-api-tests/issues/4) |
| RB-02 Reserva sem campo obrigatório responde 500 | média | [#5](https://github.com/nxbrv/newman-api-tests/issues/5) |
| RB-03 POST com Accept não suportado responde 418, mas grava a reserva | **alta** | [#6](https://github.com/nxbrv/newman-api-tests/issues/6) |
| RB-04 Accept com vários tipos responde 418 | baixa | [#7](https://github.com/nxbrv/newman-api-tests/issues/7) |
| RB-05 depositpaid false enviado em XML é gravado como true | **alta** | [#8](https://github.com/nxbrv/newman-api-tests/issues/8) |
| RB-06 totalprice com centavos é truncado | **alta** | [#9](https://github.com/nxbrv/newman-api-tests/issues/9) |
| RB-07 totalprice não numérico é aceito e gravado como null | média | [#10](https://github.com/nxbrv/newman-api-tests/issues/10) |
| RB-08 Reserva com checkout antes do checkin é aceita | média | [#11](https://github.com/nxbrv/newman-api-tests/issues/11) |
| RB-09 Data inválida é aceita e devolvida como "0NaN-aN-aN" | média | [#12](https://github.com/nxbrv/newman-api-tests/issues/12) |
| RB-10 PATCH só do checkin apaga o checkout | **alta** | [#13](https://github.com/nxbrv/newman-api-tests/issues/13) |
| RB-11 PATCH aceita firstname nulo | média | [#14](https://github.com/nxbrv/newman-api-tests/issues/14) |
| RB-12 bookingid no corpo muda o id da reserva, e a API responde 405 | **alta** | [#15](https://github.com/nxbrv/newman-api-tests/issues/15) |
| RB-13 PUT mantém campos que não foram enviados | média | [#16](https://github.com/nxbrv/newman-api-tests/issues/16) |
| RB-14 Filtro checkin exclui a própria data | média | [#17](https://github.com/nxbrv/newman-api-tests/issues/17) |
| RB-15 Filtro checkout faz o contrário do documentado | média | [#18](https://github.com/nxbrv/newman-api-tests/issues/18) |
| RB-16 Reserva inexistente responde 405 no DELETE, PUT e PATCH | baixa | [#19](https://github.com/nxbrv/newman-api-tests/issues/19) |
| RB-17 Excluir reserva responde 201 Created | baixa | [#20](https://github.com/nxbrv/newman-api-tests/issues/20) |
| RB-18 Resposta em XML vem com Content-Type text/html | baixa | [#21](https://github.com/nxbrv/newman-api-tests/issues/21) |

**Severidade:** alta perde ou corrompe dado sem aviso. Média aceita dado inválido ou responde de um jeito que leva o
cliente ao erro. Baixa é status ou cabeçalho fora do padrão HTTP, sem perda de dado.

**Como o job exploratório decide.** O [`cacar-bugs.mjs`](scripts/cacar-bugs.mjs) roda a pasta Bugs e compara o
resultado com o catálogo [`data/bugs-restful-booker.json`](data/bugs-restful-booker.json), que liga cada RB-NN à issue
dele. Falhar é o esperado, e a tabela com a situação de cada bug vai para o resumo da execução no GitHub. O job só
fica vermelho quando algo **muda**:

| Situação | Quer dizer | Resultado |
|---|---|---|
| 🐞 reproduz | o teste do comportamento correto falhou: o bug continua lá | ok |
| ✅ não reproduz mais | o teste passou: o bug sumiu, ou o teste deixou de pegá-lo | falha: confira à mão e feche a issue |
| ⚠️ inconclusivo | a preparação (token, reserva) falhou: o resultado não vale | falha |
| ⚠️ não rodou | nenhum teste daquele bug rodou | falha |

Mesmo vermelho, o job não bloqueia o PR (`continue-on-error`). Simulei com um proxy: com o RB-01 e o RB-17 "corrigidos",
o job marcou cada um como "não reproduz mais" e falhou. Com o login quebrado, marcou os 18 como inconclusivos, em vez
de contar falhas de preparação como bugs.

## Análise dos resultados

Os números da última execução estão na [página de relatórios](https://nxbrv.github.io/newman-api-tests/). Aqui fica a
leitura deles.

### O que os testes provam

- **Cobertura.** Todos os endpoints das duas APIs (menos o `/ping` do Restful-Booker, que só serve para saber se
  ela subiu), com casos positivos, negativos e de limite, contrato nas respostas
  com dados e conferência do estado gravado depois de toda alteração ou recusa.
- **Que eles falham quando devem.** Simulei regressões com um proxy entre o Newman e a API: as 8 do ServeRest e as 10
  do Restful-Booker listadas acima foram pegas. No job exploratório, bug "corrigido", Limpeza quebrada e preparação
  que falha também viraram alerta. Um teste que nunca foi visto falhando não entra.
- **Que eles não dependem de ordem.** Toda execução no CI embaralha as requisições com uma semente nova.

### O que os testes encontraram

**ServeRest:** uma divergência entre o Swagger e a API (`idCarrinho` × `idCarrinhos`), reportada no
[ServeRest#666](https://github.com/ServeRest/ServeRest/issues/666). Os comportamentos que surpreendem, como `400`
para id inexistente ou `PUT` que cadastra, estão no Swagger, então são contrato, e não bug.

**Restful-Booker:** 18 bugs, 5 de severidade alta. Agrupados pelo tipo de falha:

| Tipo de falha | Bugs | Quantos |
|---|---|---|
| Entrada inválida aceita ou mal recusada | RB-02, RB-07, RB-08, RB-09, RB-11 | 5 |
| Alteração que corrompe o registro | RB-10, RB-12, RB-13 | 3 |
| Conversão de tipo ou formato | RB-05, RB-06, RB-18 | 3 |
| Status HTTP enganoso | RB-01, RB-16, RB-17 | 3 |
| Negociação de conteúdo (Accept) | RB-03, RB-04 | 2 |
| Filtros da busca | RB-14, RB-15 | 2 |

**Três pontos do código explicam 9 dos 18 bugs.** O `Object.assign` raso do `update` (RB-10, RB-12 e RB-13), a
validação que só confere se o campo existe e não roda no PATCH (RB-07, RB-08, RB-09 e RB-11), e a conversão de tipos
na saída, com `parseInt` e `Boolean` (RB-05 e RB-06). Num projeto de verdade, eu levaria isso ao time como três
correções, e não como nove tickets soltos.

**Dois bugs de severidade alta não aparecem na resposta.** No RB-03, a API responde 418, e no RB-12, 405: o cliente
conclui que nada aconteceu. Só o `GET` de conferência mostrou que a reserva foi gravada (RB-03) ou mudou de id
(RB-12). É o primeiro princípio da [estratégia](#estratégia-de-teste) pagando a conta: verificar o efeito, não só a
resposta.

### O que ficou de fora

- **Performance.** O tempo máximo por resposta pega travamentos, mas não mede carga. Isso está no meu projeto de
  [testes com k6](https://github.com/nxbrv/k6-performance-tests).
- **Concorrência.** O código do Restful-Booker guarda a reserva em uma variável global durante o cadastro (falta um
  `let`), então duas requisições simultâneas podem se misturar. Vi isso no código, mas não escrevi um teste que
  reproduza com confiança.
- **Segurança além da autorização.** Os testes conferem quem pode alterar o quê, mas não procuram injeção nem
  vazamento de dados.
- **Expiração do token do ServeRest** (10 minutos). Testar exigiria esperar ou manipular o relógio do container.
- **Formatos menos usados do Restful-Booker.** O XML tem cobertura parcial, e o `x-www-form-urlencoded` não tem
  nenhuma.

## Como rodar

Pré-requisitos: Node 20+ e Docker. Com Podman, prefixe os comandos do compose: `COMPOSE="podman compose" npm run app:up`.

```bash
npm install
npm run app:up            # sobe o ServeRest (localhost:3100) e o Restful-Booker (localhost:3101)
npm test                  # toda a regressão, com relatórios em reports/
npm run test:login        # só uma pasta: test:login, test:usuarios, test:produtos, test:carrinhos ou test:fluxo
npm run test:dados        # só a validação de campos, uma vez por linha de data/campos.json
npm run test:booker       # só o Restful-Booker
npm run test:bugs         # caça a bugs: a tabela vai para reports/restful-booker-bugs.md
npm run test:ordem        # embaralha a ordem dos testes do ServeRest (test:booker:ordem, do Restful-Booker)
npm run validar           # confere as collections sem subir as APIs
npm run app:down
```

Para subir uma API só: `npm run app:up:serverest` ou `npm run app:up:booker`.

Para explorar no Postman, importe os arquivos de `collections/` e `environments/` e escolha o ambiente **Local**.

| Variável | Padrão | Para quê |
|---|---|---|
| `AMBIENTE` | `local` | arquivo de `environments/` a usar (`local` ou `ci`) |
| `COMPOSE` | `docker compose` | comando de compose (ex.: `podman compose`) |
| `SEMENTE` | aleatória | repete uma ordem do `test:ordem` ou do `test:booker:ordem` |

## Estrutura

```
collections/
├── serverest.postman_collection.json       # testes do ServeRest: uma pasta por recurso
└── restful-booker.postman_collection.json  # regressão do Restful-Booker e a pasta Bugs
data/
├── campos.json                             # uma linha por caso de validação de campo
└── bugs-restful-booker.json                # catálogo: cada RB-NN com a issue e a severidade
environments/
├── local.postman_environment.json          # URLs e tempo máximo na minha máquina
└── ci.postman_environment.json             # os mesmos, no GitHub Actions
scripts/
├── aguardar-app.mjs                        # espera a API responder
├── cacar-bugs.mjs                          # roda a pasta Bugs e compara com o catálogo
├── montar-pagina.mjs                       # monta o site do GitHub Pages a partir de reports/
├── ordem-aleatoria.mjs                     # prova que os testes são independentes
├── testar-dados.mjs                        # roda a pasta Dados e gera o JUnit dela
└── validar-collection.mjs                  # sintaxe e convenções das collections
docker-compose.yml                          # as duas APIs com versão fixa (local e CI)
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
- **Trava contra alvo remoto.** Se o `baseUrl` (ou `bookerUrl`) ou a URL da requisição não for local, ela não sai e a
  execução falha. Falhar é essencial: pular os testes em silêncio deixaria o pipeline verde sem testar nada.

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
Reportei no ServeRest: [ServeRest#666](https://github.com/ServeRest/ServeRest/issues/666).

**No Restful-Booker,** os tipos vêm da documentação que a própria imagem serve em `/apidoc`. O `additionalneeds` é o
único campo opcional, e o `totalprice` é `number`, não inteiro: a documentação diz Number, e perder os centavos é o
RB-06.

### Bugs propositais: regressão e exploração separadas

- **Pasta Bugs à parte, e não testes que esperam o comportamento errado.** Um teste que espera `500` para um campo
  faltando passa hoje e "quebra" no dia em que o bug for corrigido. A pasta Bugs inverte isso: o teste diz o que é
  certo, falha hoje e avisa quando o bug sumir.
- **Um comportamento, um lugar.** A regressão de "Excluir reserva" confere que a reserva sumiu. O status `201` fica só
  no RB-17. Assim nenhum teste depende de um bug para passar.
- **A imagem é fixada pelo digest.** O Restful-Booker só publica `latest`. Sem o digest, uma atualização mudaria os
  bugs sem ninguém ter mexido no projeto.
- **Issue aberta aqui, não no projeto original.** Os bugs são de propósito, e lá seriam ruído. Aqui elas registram o
  achado como num projeto de verdade: passos, esperado, obtido, causa e severidade.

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
| Ambiente | o que muda conforme **onde** roda | `baseUrl`, `bookerUrl`, `tempoMaximoMs` |
| Collection | dados criados **durante** a execução | `usuarioId`, `adminToken`, `reservaId` |

O tempo máximo é maior no CI (2 s, contra 1 s local) porque o runner é compartilhado. Ele pega travamentos, e não
mede performance: para isso existe o meu projeto de [testes com k6](https://github.com/nxbrv/k6-performance-tests).

### Reporters

| Reporter | Para quem | Onde aparece |
|---|---|---|
| `cli` | quem está rodando | terminal e log do job |
| `junit` | o GitHub | check e resumo no PR |
| `htmlextra` | quem investiga uma falha | um HTML por suíte em `reports/`, artifact no CI |
| resumo próprio | quem acompanha os bugs | `reports/restful-booker-bugs.md` e o resumo da execução no GitHub |
| página própria | quem chega pelo portfólio | [GitHub Pages](https://nxbrv.github.io/newman-api-tests/): resumo, bugs, histórico e os htmlextra |

### Relatórios no GitHub Pages

- **Por que publicar, se o CI já guarda os relatórios?** O artifact expira em 14 dias, exige login no GitHub e chega
  num zip. A página abre direto no navegador, e é por ela que alguém de fora vê o resultado.
- **Prévia em todo PR, publicada só da `main`.** No PR, o job `pagina` gera o site como artifact, então dá para
  revisar a página antes do merge. O job `publicar` só roda na `main`, e o ambiente `github-pages` também só aceita a
  `main`: são duas travas.
- **Publicada mesmo com teste falhando.** É quando o relatório mais importa. A página nunca mostra como sucesso uma
  suíte que não rodou: arquivo ausente ou sem testes aparece como "não rodou" ou "nenhum teste". A ordem aleatória
  também entra, com a semente: se ela falha, o CI fica vermelho, e a página precisa ficar também.
- **Histórico sem branch extra.** O `montar-pagina.mjs` baixa o `historico.json` publicado, acrescenta a execução e
  publica de novo. Assim o workflow não precisa de permissão de escrita no repositório. Se a leitura falhar (fora a
  primeira publicação, que dá 404), o job falha em vez de publicar um histórico truncado. Re-executar um job substitui
  a linha da execução, em vez de duplicá-la.
- **Montar e publicar no mesmo job, uma execução por vez.** Cada execução lê o histórico publicado pela anterior. Com a
  montagem e o deploy em jobs separados, a seguinte começaria a ler antes de o deploy anterior terminar, e a linha da
  anterior sumiria sem erro. Limite que ficou: o GitHub deixa só uma execução esperando na fila. Com três merges
  seguidos, a do meio é cancelada enquanto espera e não entra no histórico. Os testes dela rodaram e o resultado fica
  na aba Actions; só a linha da página se perde. Resolver isso pediria guardar o histórico fora do Pages (numa branch,
  por exemplo), com permissão de escrita no repositório, e para um projeto com um autor o custo não compensa.
- **O que fica público:** os relatórios mostram cada requisição, com tokens e senhas de teste. São dados de APIs em
  containers que só existiram durante o CI, e as credenciais do Restful-Booker já são públicas na documentação dele.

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

E uma que derruba tudo, mas com uma mensagem que não ajuda:

5. **`data` é uma variável global do sandbox** (os dados da iteração). Um `const data = ...` no pre-request da
   collection dá `Identifier 'data' has already been declared`, e todos os scripts falham com `api is not defined`.
   No schema do Restful-Booker, o formato de data se chama `dia` por isso.

## CI/CD

O [`api-tests.yml`](.github/workflows/api-tests.yml) roda em todo PR, a cada push na `main` e manualmente.

São três jobs de teste em paralelo, cada um com a própria API em container, e dois de relatório no fim:

| Job | Quebra o PR? | O que faz |
|---|---|---|
| ServeRest | sim | valida as collections, roda a regressão, os dados e a ordem aleatória |
| Restful-Booker | sim | roda a regressão e a ordem aleatória |
| Restful-Booker — caça a bugs | não | roda a pasta Bugs e publica a tabela dos bugs no resumo da execução |
| Página de relatórios (prévia) | não | fora da `main`: junta os relatórios dos três e monta o site como artifact |
| Publicar no GitHub Pages | não¹ | só na `main`: monta o site com o histórico e publica |

¹ Falha se não conseguir ler o histórico publicado, mas isso não quebra nenhum teste.

- **O CI usa o mesmo compose da máquina local**, e não um *service container*. Assim a versão de cada API fica num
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
- [x] **Fase 4:** Restful-Booker, com caça a bugs, issues e job exploratório
- [x] **Fase 5:** relatórios no GitHub Pages e análise dos resultados
