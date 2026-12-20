// Monta o site do GitHub Pages a partir de reports/: uma página com o resumo da execução, a situação de cada
// bug do Restful-Booker e o histórico da main, mais os relatórios htmlextra completos em relatorios/.
//
// HISTORICO_URL (só na main): de onde baixar o histórico publicado, para acrescentar esta execução.
// Sem ela (PR ou máquina local), a página mostra só a execução atual e não mexe no histórico.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const SITE = 'site';
const LIMITE_HISTORICO = 30;

const suites = [
  { nome: 'ServeRest: regressão', junit: 'serverest-junit.xml', html: 'serverest.html' },
  { nome: 'ServeRest: validação de campos', junit: 'serverest-dados-junit.xml', html: 'serverest-dados.html' },
  { nome: 'Restful-Booker: regressão', junit: 'restful-booker-junit.xml', html: 'restful-booker.html' },
  // Repetem a regressão com as requisições embaralhadas: as falhas entram na conta, as verificações não.
  { nome: 'ServeRest: ordem aleatória', ordem: 'serverest-ordem.json', repeticao: true },
  { nome: 'Restful-Booker: ordem aleatória', ordem: 'restful-booker-ordem.json', repeticao: true },
];

const escapar = (texto) =>
  String(texto).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]);
const contar = (xml, elemento) => (xml.match(new RegExp(`<${elemento}[\\s>]`, 'g')) ?? []).length;

// Arquivo ausente ou sem testes não pode aparecer como sucesso: quer dizer que a suíte não rodou.
function lerSuite({ nome, junit, html, ordem, repeticao = false }) {
  const caminho = `reports/${junit ?? ordem}`;
  if (!existsSync(caminho)) return { nome, repeticao, situacao: 'não rodou', verificacoes: 0, falhas: 0 };
  let verificacoes, falhas, detalhe;
  if (junit) {
    const xml = readFileSync(caminho, 'utf8');
    verificacoes = contar(xml, 'testcase');
    falhas = contar(xml, 'failure') + contar(xml, 'error');
  } else {
    // Escrito pelo ordem-aleatoria.mjs. Erro do Newman (collection inválida, por exemplo) conta como falha.
    const resultado = JSON.parse(readFileSync(caminho, 'utf8'));
    verificacoes = resultado.verificacoes;
    falhas = resultado.erro ? Math.max(resultado.falhas, 1) : resultado.falhas;
    detalhe = `semente ${resultado.semente}`;
  }
  const situacao = falhas > 0 ? 'falhou' : verificacoes === 0 ? 'nenhum teste' : 'passou';
  const relatorio = html && existsSync(`reports/${html}`) ? html : undefined;
  return { nome, repeticao, situacao, verificacoes, falhas, detalhe, html: relatorio };
}

function lerBugs() {
  const caminho = 'reports/restful-booker-bugs.json';
  if (!existsSync(caminho)) return undefined;
  return JSON.parse(readFileSync(caminho, 'utf8'));
}

// 404 é a primeira publicação: começa do zero. Qualquer outro erro interrompe, para não publicar
// por cima um histórico truncado.
async function lerHistorico(url) {
  if (!url) return { historico: [], publicado: false };
  // O parâmetro evita a cópia em cache do CDN do Pages, que pode ter até 10 minutos.
  const resposta = await fetch(`${url}?execucao=${process.env.GITHUB_RUN_ID ?? Date.now()}`);
  if (resposta.status === 404) return { historico: [], publicado: true };
  if (!resposta.ok) throw new Error(`não consegui ler o histórico em ${url}: HTTP ${resposta.status}`);
  const historico = await resposta.json();
  if (!Array.isArray(historico)) throw new Error(`o histórico em ${url} não é uma lista`);
  return { historico, publicado: true };
}

const repositorio = process.env.GITHUB_REPOSITORY;
const servidor = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
const linkRepo = (caminho) => (repositorio ? `${servidor}/${repositorio}/${caminho}` : undefined);
const link = (url, texto) => (url ? `<a href="${escapar(url)}">${escapar(texto)}</a>` : escapar(texto));

const resultados = suites.map(lerSuite);
const bugs = lerBugs();
const { historico, publicado } = await lerHistorico(process.env.HISTORICO_URL).catch((erro) => {
  console.error(`✗ ${erro.message}. A página não foi montada, para não apagar o histórico publicado.`);
  process.exit(1);
});

const sha = process.env.COMMIT_SHA || process.env.GITHUB_SHA;
const execucao = {
  data: new Date().toISOString(),
  commit: sha?.slice(0, 7),
  execucao: process.env.GITHUB_RUN_ID,
  verificacoes: resultados
    .filter(({ repeticao }) => !repeticao)
    .reduce((total, { verificacoes }) => total + verificacoes, 0),
  falhas: resultados.reduce((total, { falhas }) => total + falhas, 0),
  suitesSemResultado: resultados.filter(({ situacao }) => ['não rodou', 'nenhum teste'].includes(situacao)).length,
  bugsReproduzem: bugs?.linhas.filter(({ situacao }) => situacao === 'reproduz').length,
  bugsTotal: bugs?.linhas.length,
};
const regressaoOk = execucao.falhas === 0 && execucao.suitesSemResultado === 0;
// "Re-run failed jobs" repete o id da execução: a linha nova substitui a antiga. A ordem é a do id, e não a de
// chegada, porque uma execução mais antiga pode terminar depois de uma mais nova.
const novoHistorico = publicado
  ? [execucao, ...historico.filter((item) => item.execucao !== execucao.execucao)]
      .sort((a, b) => Number(b.execucao) - Number(a.execucao))
      .slice(0, LIMITE_HISTORICO)
  : [execucao];

// --- HTML ---

const selo = (situacao) => {
  const classe = { passou: 'ok', reproduz: 'bug' }[situacao] ?? 'alerta';
  return `<span class="selo ${classe}">${escapar(situacao)}</span>`;
};

const tabelaSuites = resultados
  .map(
    ({ nome, situacao, verificacoes, falhas, detalhe, html }) => `
      <tr>
        <td>${escapar(nome)}</td>
        <td class="num">${verificacoes}</td>
        <td class="num">${falhas}</td>
        <td>${selo(situacao)}</td>
        <td>${html ? `<a href="relatorios/${html}">relatório completo</a>` : escapar(detalhe ?? '—')}</td>
      </tr>`,
  )
  .join('');

function secaoBugs() {
  if (!bugs) {
    return `<p>${selo('não rodou')} A caça a bugs não gerou resultado nesta execução.</p>`;
  }
  const porSeveridade = ['alta', 'média', 'baixa']
    .map((severidade) => `${bugs.linhas.filter((bug) => bug.severidade === severidade).length} ${severidade}`)
    .join(', ');
  const linhas = bugs.linhas
    .map(
      ({ id, nome, issue, severidade, situacao }) => `
      <tr>
        <td><strong>${escapar(id)}</strong> ${escapar((nome ?? id).replace(`${id} `, ''))}</td>
        <td>${escapar(severidade)}</td>
        <td>${issue ? link(linkRepo(`issues/${issue}`), `#${issue}`) : '—'}</td>
        <td>${selo(situacao)}</td>
      </tr>`,
    )
    .join('');
  const problemas =
    bugs.problemas.length > 0
      ? `<div class="aviso"><strong>Precisa de atenção:</strong><ul>${bugs.problemas.map((p) => `<li>${escapar(p)}</li>`).join('')}</ul></div>`
      : '';
  return `
    <p><strong>${execucao.bugsReproduzem} de ${execucao.bugsTotal}</strong> bugs conhecidos reproduzem (${porSeveridade}).
    Cada teste confere o comportamento <em>correto</em>: falhar quer dizer que o bug continua lá.
    <a href="relatorios/restful-booker-bugs.html">Relatório completo</a>.</p>
    ${problemas}
    <table>
      <thead><tr><th>Comportamento esperado</th><th>Severidade</th><th>Issue</th><th>Situação</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table>`;
}

function secaoHistorico() {
  const aviso = publicado
    ? `Últimas ${LIMITE_HISTORICO} execuções na <code>main</code>, da mais recente para a mais antiga.`
    : 'Prévia (PR ou máquina local): o histórico só é atualizado nas execuções da <code>main</code>.';
  const linhas = novoHistorico
    .map(
      (item) => `
      <tr>
        <td>${escapar(item.data.slice(0, 16).replace('T', ' '))} UTC</td>
        <td>${item.commit ? link(linkRepo(`commit/${item.commit}`), item.commit) : '—'}</td>
        <td class="num">${item.verificacoes}</td>
        <td class="num">${item.falhas}</td>
        <td class="num">${item.bugsTotal === undefined ? '—' : `${item.bugsReproduzem} de ${item.bugsTotal}`}</td>
        <td>${item.execucao ? link(linkRepo(`actions/runs/${item.execucao}`), 'execução') : '—'}</td>
      </tr>`,
    )
    .join('');
  return `
    <p>${aviso}</p>
    <table>
      <thead><tr><th>Quando</th><th>Commit</th><th>Verificações</th><th>Falhas</th><th>Bugs que reproduzem</th><th>CI</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table>`;
}

const origem = [
  execucao.commit ? `Commit ${link(linkRepo(`commit/${sha}`), execucao.commit)}` : 'Gerado localmente',
  execucao.execucao ? link(linkRepo(`actions/runs/${execucao.execucao}`), 'execução no GitHub Actions') : undefined,
]
  .filter(Boolean)
  .join(', ')
  .concat('.');

const pagina = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Testes de API: relatórios</title>
  <style>
    :root { color-scheme: light dark; --fundo: #fff; --texto: #1f2328; --suave: #59636e; --borda: #d1d9e0;
      --ok: #1a7f37; --bug: #9a6700; --alerta: #cf222e; --faixa: #f6f8fa; }
    @media (prefers-color-scheme: dark) { :root { --fundo: #0d1117; --texto: #e6edf3; --suave: #9198a1;
      --borda: #3d444d; --ok: #3fb950; --bug: #d29922; --alerta: #f85149; --faixa: #151b23; } }
    body { margin: 0; background: var(--fundo); color: var(--texto); font: 16px/1.5 system-ui, sans-serif; }
    main { max-width: 960px; margin: 0 auto; padding: 32px 20px 64px; }
    h1 { font-size: 1.75rem; margin: 0 0 4px; }
    h2 { font-size: 1.25rem; margin: 40px 0 8px; padding-bottom: 6px; border-bottom: 1px solid var(--borda); }
    p.origem, footer { color: var(--suave); font-size: 0.9rem; }
    a { color: inherit; text-underline-offset: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.95rem; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--borda); vertical-align: top; }
    th { color: var(--suave); font-weight: 600; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tbody tr:nth-child(even) { background: var(--faixa); }
    .resumo { margin-top: 20px; padding: 14px 16px; border: 1px solid var(--borda); border-left: 4px solid var(--cor);
      border-radius: 6px; }
    .selo { white-space: nowrap; font-weight: 600; color: var(--cor); }
    .ok { --cor: var(--ok); } .bug { --cor: var(--bug); } .alerta { --cor: var(--alerta); }
    .aviso { border: 1px solid var(--alerta); border-radius: 6px; padding: 8px 14px; margin: 12px 0; }
    code { font-size: 0.9em; }
  </style>
</head>
<body>
<main>
  <h1>Testes de API: ServeRest e Restful-Booker</h1>
  <p class="origem">${origem} ${escapar(execucao.data.slice(0, 16).replace('T', ' '))} UTC.</p>

  <div class="resumo ${regressaoOk ? 'ok' : 'alerta'}">
    <strong>${regressaoOk ? 'Regressão sem falhas' : 'A regressão tem problemas'}:</strong>
    ${execucao.verificacoes} verificações, ${execucao.falhas} falhas${execucao.suitesSemResultado > 0 ? `, ${execucao.suitesSemResultado} suíte(s) sem resultado` : ''}.
  </div>

  <h2>Regressão</h2>
  <p>Estas suítes quebram o PR. Cada verificação é uma asserção do Newman. A ordem aleatória repete a regressão com
  as requisições embaralhadas: as falhas dela entram na conta, as verificações não.</p>
  <table>
    <thead><tr><th>Suíte</th><th>Verificações</th><th>Falhas</th><th>Situação</th><th>Detalhes</th></tr></thead>
    <tbody>${tabelaSuites}</tbody>
  </table>

  <h2>Caça a bugs (Restful-Booker)</h2>
  ${secaoBugs()}

  <h2>Histórico</h2>
  ${secaoHistorico()}

  <footer>
    <p>${link(linkRepo(''), 'Código, estratégia e análise no README')}. Os relatórios completos mostram cada
    requisição e resposta. Os tokens que aparecem neles são de APIs em containers que só existiram durante o CI.</p>
  </footer>
</main>
</body>
</html>
`;

rmSync(SITE, { recursive: true, force: true });
mkdirSync(`${SITE}/relatorios`, { recursive: true });
for (const arquivo of [...suites.map(({ html }) => html), 'restful-booker-bugs.html']) {
  if (existsSync(`reports/${arquivo}`)) copyFileSync(`reports/${arquivo}`, `${SITE}/relatorios/${arquivo}`);
}
writeFileSync(`${SITE}/index.html`, pagina);
writeFileSync(`${SITE}/historico.json`, `${JSON.stringify(novoHistorico, null, 2)}\n`);

console.log(`✓ ${SITE}/ montado: ${execucao.verificacoes} verificações, ${execucao.falhas} falhas, histórico com ${novoHistorico.length} execução(ões)`);
