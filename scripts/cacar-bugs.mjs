// Job exploratório: roda a pasta "Bugs" do Restful-Booker e compara com o catálogo (data/bugs-restful-booker.json).
// Cada teste da pasta confere o comportamento CORRETO, então falhar é o esperado: quer dizer que o bug ainda existe.
// O script só falha quando algo muda: um bug que não reproduz mais (feche a issue) ou um problema na execução.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import newman from 'newman';

const catalogo = JSON.parse(readFileSync('data/bugs-restful-booker.json', 'utf8'));
const repositorio = process.env.GITHUB_REPOSITORY ?? 'nxbrv/newman-api-tests';

// Testes que não dizem nada sobre o bug: se falharem, o problema é da execução.
const ehDaExecucao = (teste) => /^(Preparação|Callback de|Responde em menos de)/.test(teste);

const porRequisicao = new Map(); // nome da requisição → [{ teste, erro }]
const problemas = [];

function registrar(requisicao, teste, erro) {
  if (!porRequisicao.has(requisicao)) porRequisicao.set(requisicao, []);
  porRequisicao.get(requisicao).push({ teste, erro });
}

function situacaoDe({ id }) {
  const nome = [...porRequisicao.keys()].find((requisicao) => requisicao.startsWith(`${id} `));
  const todos = porRequisicao.get(nome) ?? [];
  // Sem a preparação (token, reserva), o teste falharia ou passaria por outro motivo: o resultado não vale.
  if (todos.some(({ teste, erro }) => erro && ehDaExecucao(teste))) return { nome, situacao: 'inconclusivo' };
  const testes = todos.filter(({ teste }) => !ehDaExecucao(teste));
  if (testes.length === 0) return { nome: nome ?? id, situacao: 'não rodou' };
  const falhas = testes.filter(({ erro }) => erro);
  return falhas.length > 0
    ? { nome, situacao: 'reproduz', detalhe: falhas.map(({ teste, erro }) => `${teste}: ${erro.message}`).join('; ') }
    : { nome, situacao: 'não reproduz mais' };
}

function relatorio(linhas) {
  const icone = {
    reproduz: '🐞 reproduz',
    'não reproduz mais': '✅ não reproduz mais',
    inconclusivo: '⚠️ inconclusivo',
    'não rodou': '⚠️ não rodou',
  };
  const issue = (numero) => (numero ? `[#${numero}](https://github.com/${repositorio}/issues/${numero})` : '—');
  const tabela = linhas.map(({ id, issue: numero, severidade, nome, situacao }) =>
    `| ${nome.replace(`${id} `, `**${id}** `)} | ${issue(numero)} | ${severidade} | ${icone[situacao]} |`);
  const reproduzem = linhas.filter(({ situacao }) => situacao === 'reproduz').length;
  return [
    '## Restful-Booker: caça a bugs',
    '',
    `**${reproduzem} de ${linhas.length} bugs conhecidos reproduzem.** Cada teste confere o comportamento correto: falhar quer dizer que o bug continua lá.`,
    '',
    '| Bug (comportamento esperado) | Issue | Severidade | Situação |',
    '| --- | --- | --- | --- |',
    ...tabela,
    ...(problemas.length > 0 ? ['', '### Precisa de atenção', '', ...problemas.map((problema) => `- ${problema}`)] : []),
    '',
  ].join('\n');
}

newman
  .run(
    {
      collection: 'collections/restful-booker.postman_collection.json',
      environment: `environments/${process.env.AMBIENTE ?? 'local'}.postman_environment.json`,
      folder: ['Bugs', 'Limpeza'],
      reporters: ['cli', 'htmlextra'],
      reporter: {
        cli: { noSummary: true },
        htmlextra: {
          export: 'reports/restful-booker-bugs.html',
          title: 'Restful-Booker: caça a bugs (falha = o bug continua lá)',
          browserTitle: 'Restful-Booker: caça a bugs',
        },
      },
    },
    (erro, resumo) => {
      if (erro) problemas.push(`O Newman não rodou: ${erro.message}`);
      // Erro de script ou de rede não é asserção, mas invalida o resultado daquele bug.
      for (const { error, source } of resumo?.run.failures ?? []) {
        if (error.test === undefined) problemas.push(`${source?.name}: erro de execução: ${error.message}`);
      }
      for (const [requisicao, testes] of porRequisicao) {
        // Fora dos RB-NN (a Limpeza), qualquer falha é problema: falhar só é o esperado num teste de bug.
        const ehDeBug = requisicao.startsWith('RB-');
        for (const { teste, erro: falha } of testes) {
          if (falha && (!ehDeBug || ehDaExecucao(teste))) problemas.push(`${requisicao}: ${teste}: ${falha.message}`);
        }
        if (requisicao.startsWith('RB-') && !catalogo.some(({ id }) => requisicao.startsWith(`${id} `))) {
          problemas.push(`${requisicao}: não está no catálogo (data/bugs-restful-booker.json)`);
        }
      }

      const linhas = catalogo.map((bug) => ({ ...bug, ...situacaoDe(bug) }));
      for (const { id, issue, situacao } of linhas) {
        if (situacao === 'não reproduz mais') {
          problemas.push(`${id} não reproduz mais: confira à mão e, se o bug sumiu, feche a issue #${issue} e tire o teste da pasta Bugs.`);
        }
        if (situacao === 'não rodou') problemas.push(`${id}: nenhum teste rodou.`);
      }

      const markdown = relatorio(linhas);
      mkdirSync('reports', { recursive: true });
      writeFileSync('reports/restful-booker-bugs.md', markdown);
      // Para a página de relatórios (scripts/montar-pagina.mjs).
      const resultado = { linhas: linhas.map(({ detalhe, ...linha }) => linha), problemas };
      writeFileSync('reports/restful-booker-bugs.json', `${JSON.stringify(resultado, null, 2)}\n`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);

      console.log(`\n${markdown}`);
      if (problemas.length > 0) {
        console.error(`✗ ${problemas.length} mudança(s) ou problema(s) em relação ao catálogo. Veja "Precisa de atenção".`);
        process.exitCode = 1;
        return;
      }
      console.log('✓ O resultado bate com o catálogo: todos os bugs conhecidos reproduzem e nada mais falhou.');
    },
  )
  .on('assertion', (erro, { assertion, item }) => registrar(item.name, assertion, erro));
