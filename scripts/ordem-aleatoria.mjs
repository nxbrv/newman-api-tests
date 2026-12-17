// Prova que os testes são independentes: embaralha as requisições de cada pasta e roda a collection.
// A semente aparece no log. Para repetir a mesma ordem: SEMENTE=123 npm run test:ordem
import { readFileSync } from 'node:fs';
import newman from 'newman';

const semente = Number(process.env.SEMENTE ?? Date.now() % 1_000_000);
if (!Number.isInteger(semente)) {
  console.error(`SEMENTE inválida: "${process.env.SEMENTE}". Use um número inteiro.`);
  process.exit(1);
}

// Math.random não aceita semente, e sem ela uma falha de ordem não daria para reproduzir (mulberry32).
let estado = semente;
function aleatorio() {
  estado = (estado + 0x6d2b79f5) | 0;
  let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
}

function embaralhar(lista) {
  for (let i = lista.length - 1; i > 0; i -= 1) {
    const j = Math.floor(aleatorio() * (i + 1));
    [lista[i], lista[j]] = [lista[j], lista[i]];
  }
}

const collection = JSON.parse(readFileSync('collections/serverest.postman_collection.json', 'utf8'));
// "Dados" precisa de um arquivo de dados: roda no test:dados.
collection.item = collection.item.filter((pasta) => pasta.name !== 'Dados');
// Só dentro das pastas: a ordem entre elas fica, porque "Limpeza" precisa ser a última.
// O fluxo é a exceção: cada passo depende do anterior.
function embaralharPasta(pasta) {
  if (!pasta.item) return; // é uma requisição, não uma pasta
  if (pasta.name === 'Fluxo de compra') return;
  embaralhar(pasta.item);
  pasta.item.forEach(embaralharPasta);
}
collection.item.forEach(embaralharPasta);

console.log(`Semente: ${semente}`);
newman.run(
  {
    collection,
    environment: `environments/${process.env.AMBIENTE ?? 'local'}.postman_environment.json`,
    reporters: 'cli',
    reporter: { cli: { noSummary: true } },
  },
  (erro, resumo) => {
    const falhas = resumo?.run.failures.length ?? 0;
    const { total = 0 } = resumo?.run.stats.assertions ?? {};
    // Zero asserções também é falha: significa que nada foi testado.
    if (erro || falhas > 0 || total === 0) {
      const motivo = erro?.message ?? (falhas > 0 ? `${falhas} falha(s)` : 'nenhuma asserção rodou');
      console.error(`\n✗ ${motivo}. Para repetir: SEMENTE=${semente} npm run test:ordem`);
      process.exitCode = 1;
      return;
    }
    console.log(`\n✓ ${total} asserções passaram em ordem aleatória (semente ${semente})`);
  },
);
