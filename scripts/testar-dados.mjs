// Roda a pasta "Dados" uma vez por linha de data/campos.json e gera o próprio JUnit.
// O reporter junit do Newman 6.2.3 não serve aqui: quando os scripts usam pm.sendRequest, ele guarda só a
// última iteração, e o check do PR ficaria verde com falhas nas outras linhas.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import newman from 'newman';

const escapar = (texto) =>
  String(texto).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);

function gravarJunit(suites) {
  const xml = suites.map(({ nome, testes }) => {
    const casos = testes.map(({ nome: teste, erro }) => {
      const falha = erro ? `<failure message="${escapar(erro.message)}">${escapar(erro.stack ?? erro.message)}</failure>` : '';
      return `    <testcase classname="${escapar(nome)}" name="${escapar(teste)}">${falha}</testcase>`;
    });
    const falhas = testes.filter(({ erro }) => erro).length;
    return `  <testsuite name="${escapar(nome)}" tests="${testes.length}" failures="${falhas}">\n${casos.join('\n')}\n  </testsuite>`;
  });
  mkdirSync('reports', { recursive: true });
  writeFileSync(
    'reports/serverest-dados-junit.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="Dados">\n${xml.join('\n')}\n</testsuites>\n`,
  );
}

// Grava o erro também no JUnit: sem o arquivo, o check do PR sairia verde só com a suíte principal.
function encerrar(erro) {
  console.error(`✗ Os testes de dados não rodaram: ${erro.message}`);
  gravarJunit([{ nome: 'Dados', testes: [{ nome: 'Os testes de dados rodaram', erro }] }]);
  process.exit(1);
}

function lerLinhas() {
  try {
    const linhas = JSON.parse(readFileSync('data/campos.json', 'utf8'));
    if (linhas.length === 0) throw new Error('o arquivo está vazio');
    return linhas;
  } catch (erro) {
    return encerrar(new Error(`data/campos.json: ${erro.message}`));
  }
}

const linhas = lerLinhas();
const suites = linhas.map(({ recurso, campo, caso, erro }) => ({
  nome: `${recurso}.${campo} ${caso}`,
  // A resposta e o que ficou gravado. Login recusado não tem o que gravar.
  esperados: recurso === 'login' && erro ? 1 : 2,
  testes: [],
}));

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
      if (erro) encerrar(erro);
      // Erro de script ou de rede não é asserção, mas também precisa aparecer no relatório.
      for (const { error, cursor, source } of resumo.run.failures) {
        if (error.test === undefined) suites[cursor.iteration].testes.push({ nome: `${source?.name}: erro de execução`, erro: error });
      }
      // Um teste que some não falha sozinho. Os testes comuns e os da Limpeza não contam: rodam em toda linha.
      for (const { nome, esperados, testes } of suites) {
        const daLinha = testes.filter((teste) => teste.nome.startsWith(`${nome}: `)).length;
        if (daLinha !== esperados) {
          const falta = new Error(`rodaram ${daLinha} testes desta linha, e o esperado era ${esperados}`);
          testes.push({ nome: 'Todos os testes da linha rodaram', erro: falta });
          console.error(`✗ ${nome}: ${falta.message}`);
        }
      }
      gravarJunit(suites);
      if (suites.some(({ testes }) => testes.some((teste) => teste.erro))) process.exitCode = 1;
    },
  )
  .on('assertion', (erro, { assertion, cursor, item }) => {
    const suite = suites[cursor.iteration];
    // Os testes comuns rodam em toda requisição: sem o nome dela, uma Limpeza lenta pareceria culpa da linha.
    const nome = assertion.startsWith(`${suite.nome}: `) ? assertion : `${item.name}: ${assertion}`;
    suite.testes.push({ nome, erro });
  });
