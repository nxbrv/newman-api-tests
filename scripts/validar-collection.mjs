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

// Cada collection usa a própria variável de URL, que a trava de alvo local confere.
const variavelDaUrl = {
  'collections/serverest.postman_collection.json': 'baseUrl',
  'collections/restful-booker.postman_collection.json': 'bookerUrl',
};

function validarItens(itens, onde, variavel) {
  const nomes = new Set();
  for (const item of itens) {
    const local = `${onde} / ${item.name}`;
    if (nomes.has(item.name)) erros.push(`${local}: nome repetido na mesma pasta`);
    nomes.add(item.name);
    validarScripts(item, local, false);

    if (item.item) {
      validarItens(item.item, local, variavel);
      continue;
    }

    totalRequisicoes += 1;
    const url = item.request.url ?? '';
    const inicio = `{{${variavel}}}`;
    const raw = url.raw ?? url;
    if (!(raw === inicio || raw.startsWith(`${inicio}/`) || raw.startsWith(`${inicio}?`))) {
      erros.push(`${local}: a URL deve começar com ${inicio}`);
    }
    // O Newman monta a requisição com url.host, não com url.raw: os dois precisam apontar para o mesmo lugar.
    if (typeof url === 'object' && JSON.stringify(url.host) !== JSON.stringify([inicio])) {
      erros.push(`${local}: url.host deve ser exatamente ["${inicio}"]`);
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
  const variavel = variavelDaUrl[caminho];
  if (!variavel) erros.push(`${caminho}: cadastre a variável de URL desta collection em variavelDaUrl`);
  else validarItens(collection.item, caminho, variavel);
}

// Os comandos de teste listam as pastas com --folder. Uma pasta nova fora da lista nunca rodaria, e ninguém perceberia.
// As exceções rodam em comando próprio: "Dados" no test:dados e "Bugs" no test:bugs.
const comandos = [
  ['test:serverest', 'collections/serverest.postman_collection.json', 'Dados'],
  ['test:booker', 'collections/restful-booker.postman_collection.json', 'Bugs'],
];
for (const [script, caminho, excecao] of comandos) {
  const comando = `${ler('package.json').scripts[script]} `.replaceAll("'", '');
  for (const { name } of ler(caminho).item) {
    if (name !== excecao && !comando.includes(`--folder ${name} `)) {
      erros.push(`package.json: a pasta "${name}" não está no ${script}`);
    }
  }
}

// Cada teste da pasta Bugs é um bug do catálogo, com issue aberta, e vice-versa. É o que liga o teste à issue.
const catalogo = ler('data/bugs-restful-booker.json');
const pastaBugs = ler('collections/restful-booker.postman_collection.json').item.find(({ name }) => name === 'Bugs');
if (!pastaBugs) erros.push('collections/restful-booker.postman_collection.json: falta a pasta Bugs, que o test:bugs roda');
const testesDeBug = pastaBugs?.item ?? [];
const ids = new Set();
for (const { id, issue, severidade } of catalogo) {
  const local = `data/bugs-restful-booker.json: ${id}`;
  if (!/^RB-\d{2}$/.test(id)) erros.push(`${local}: o id deve ser RB-NN`);
  if (ids.has(id)) erros.push(`${local}: id repetido`);
  ids.add(id);
  if (!Number.isInteger(issue)) erros.push(`${local}: falta o número da issue`);
  if (!['alta', 'média', 'baixa'].includes(severidade)) erros.push(`${local}: severidade deve ser alta, média ou baixa`);
  if (testesDeBug.filter(({ name }) => name.startsWith(`${id} `)).length !== 1) {
    erros.push(`${local}: precisa de exatamente uma requisição "${id} ..." na pasta Bugs`);
  }
}
for (const { name } of testesDeBug) {
  if (!ids.has(name.split(' ')[0])) erros.push(`Bugs / ${name}: o nome deve começar com um id do catálogo (RB-NN)`);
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
