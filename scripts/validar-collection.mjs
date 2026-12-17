// O "typecheck" da collection: pega, sem subir a API, erros que o Newman deixaria passar em silêncio.
import { readdirSync, readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const ler = (caminho) => JSON.parse(readFileSync(caminho, 'utf8'));
const jsonsDe = (pasta) => readdirSync(pasta).filter((nome) => nome.endsWith('.json')).map((nome) => `${pasta}/${nome}`);
const codigoDe = (evento) => [evento.script?.exec ?? []].flat().join('\n');
const semComentarios = (codigo) => codigo.replace(/^\s*\/\/.*$/gm, '');

const erros = [];
let totalRequisicoes = 0;

function validarScripts(item, onde, ehRaiz) {
  for (const evento of item.event ?? []) {
    const codigo = codigoDe(evento);
    const local = `${onde} [${evento.listen}]`;
    try {
      new Script(`(function () {${codigo}\n})`);
    } catch (erro) {
      erros.push(`${local}: erro de sintaxe: ${erro.message}`);
    }
    const limpo = semComentarios(codigo);
    // No Newman 6, pm.test com função async aparece como ✓ antes de a asserção rodar.
    if (/\b(async|await)\b/.test(limpo)) erros.push(`${local}: não use async/await, o teste passaria sem verificar nada`);
    // `api.x` usaria o pm de um script já terminado: a requisição se perde e o teste some do relatório.
    if (/\bapi\s*\./.test(limpo)) erros.push(`${local}: use api(pm).funcao(), não api.funcao()`);
    // api(pm).enviar transforma erro de callback em teste que falha. Um sendRequest solto engoliria a falha.
    if (!ehRaiz && /pm\.sendRequest/.test(limpo)) {
      erros.push(`${local}: use os ajudantes de api(pm) em vez de pm.sendRequest`);
    }
  }
}

function validarItens(itens, onde) {
  const nomes = new Set();
  for (const item of itens) {
    const local = `${onde} / ${item.name}`;
    if (nomes.has(item.name)) erros.push(`${local}: nome repetido na mesma pasta`);
    nomes.add(item.name);
    validarScripts(item, local, false);

    if (item.item) {
      validarItens(item.item, local);
      continue;
    }

    totalRequisicoes += 1;
    const url = item.request.url ?? '';
    if (!/^\{\{baseUrl\}\}([/?]|$)/.test(url.raw ?? url)) erros.push(`${local}: a URL deve começar com {{baseUrl}}`);
    // O Newman monta a requisição com url.host, não com url.raw: os dois precisam apontar para o mesmo lugar.
    if (typeof url === 'object' && JSON.stringify(url.host) !== '["{{baseUrl}}"]') {
      erros.push(`${local}: url.host deve ser exatamente ["{{baseUrl}}"]`);
    }
    if (!item.request.description) erros.push(`${local}: falta a descrição (o porquê do teste)`);
    const testes = (item.event ?? []).filter((evento) => evento.listen === 'test').map(codigoDe).join('\n');
    if (!/pm\.test\(|api\(pm\)\.testar/.test(testes)) erros.push(`${local}: requisição sem teste próprio`);
  }
}

for (const caminho of jsonsDe('collections')) {
  const collection = ler(caminho);
  if (!collection.info?.schema?.includes('/v2.1.0/')) erros.push(`${caminho}: exporte no formato Collection v2.1, o que o Newman lê`);
  validarScripts(collection, caminho, true);
  validarItens(collection.item, caminho);
}

// O test:serverest lista as pastas com --folder. Uma pasta nova fora da lista nunca rodaria, e ninguém perceberia.
// "Dados" é a exceção: roda no test:dados.
const comando = `${ler('package.json').scripts['test:serverest']} `.replaceAll("'", '');
for (const { name } of ler('collections/serverest.postman_collection.json').item) {
  if (name !== 'Dados' && !comando.includes(`--folder ${name} `)) {
    erros.push(`package.json: a pasta "${name}" não está no test:serverest`);
  }
}

// Variável que existe só em um ambiente: funciona na minha máquina e quebra no CI.
const ambientes = jsonsDe('environments').map((caminho) => ({ caminho, chaves: ler(caminho).values.map((valor) => valor.key) }));
const todasAsChaves = new Set(ambientes.flatMap((ambiente) => ambiente.chaves));
for (const { caminho, chaves } of ambientes) {
  for (const chave of todasAsChaves) {
    if (!chaves.includes(chave)) erros.push(`${caminho}: falta a variável ${chave}`);
  }
}

if (erros.length > 0) {
  console.error(`${erros.length} problema(s):\n${erros.map((erro) => `  ✗ ${erro}`).join('\n')}`);
  process.exit(1);
}
console.log(`✓ ${totalRequisicoes} requisições e ${ambientes.length} ambientes válidos`);
