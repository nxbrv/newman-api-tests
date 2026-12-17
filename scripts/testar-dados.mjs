// Roda a pasta "Dados" uma vez por linha de data/campos.json e gera o próprio JUnit.
// O reporter junit do Newman 6.2.3 não serve aqui: quando os scripts usam pm.sendRequest, ele guarda só a
// última iteração, e o check do PR ficaria verde com falhas nas outras linhas.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import newman from 'newman';

const linhas = JSON.parse(readFileSync('data/campos.json', 'utf8'));
if (linhas.length === 0) {
  console.error('✗ data/campos.json está vazio: nada seria testado');
  process.exit(1);
}
const suites = linhas.map(({ recurso, campo, caso }) => ({ nome: `${recurso}.${campo} ${caso}`, testes: [] }));

const escapar = (texto) =>
  String(texto).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function gerarJunit() {
  const xml = suites.map(({ nome, testes }) => {
    const casos = testes.map(({ nome: teste, erro }) => {
      const falha = erro ? `<failure message="${escapar(erro.message)}">${escapar(erro.stack ?? erro.message)}</failure>` : '';
      return `    <testcase classname="${escapar(nome)}" name="${escapar(teste)}">${falha}</testcase>`;
    });
    const falhas = testes.filter(({ erro }) => erro).length;
    return `  <testsuite name="${escapar(nome)}" tests="${testes.length}" failures="${falhas}">\n${casos.join('\n')}\n  </testsuite>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="Dados">\n${xml.join('\n')}\n</testsuites>\n`;
}

newman
  .run(
    {
      collection: 'collections/serverest.postman_collection.json',
      environment: `environments/${process.env.AMBIENTE ?? 'local'}.postman_environment.json`,
      iterationData: linhas,
      folder: ['Dados', 'Limpeza'],
      reporters: ['cli', 'htmlextra'],
      reporter: {
        htmlextra: {
          export: 'reports/serverest-dados.html',
          title: 'ServeRest: testes orientados a dados',
          browserTitle: 'ServeRest: testes orientados a dados',
        },
      },
    },
    (erro, resumo) => {
      if (erro) throw erro;
      // Erro de script ou de rede não é asserção, mas também precisa aparecer no relatório.
      for (const { error, cursor, source } of resumo.run.failures) {
        if (error.test === undefined) suites[cursor.iteration].testes.push({ nome: `${source?.name}: erro de execução`, erro: error });
      }
      mkdirSync('reports', { recursive: true });
      writeFileSync('reports/serverest-dados-junit.xml', gerarJunit());

      // Linha sem nenhum teste também é falha: significa que ela não foi verificada.
      const vazias = suites.filter(({ testes }) => testes.length === 0);
      for (const { nome } of vazias) console.error(`✗ ${nome}: nenhum teste rodou`);
      if (resumo.run.failures.length > 0 || vazias.length > 0) process.exitCode = 1;
    },
  )
  .on('assertion', (erro, { assertion, cursor }) => suites[cursor.iteration].testes.push({ nome: assertion, erro }));
