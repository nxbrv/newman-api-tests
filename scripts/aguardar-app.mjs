// Espera a API responder: node scripts/aguardar-app.mjs <nome> <url>
// `compose up -d` devolve o terminal assim que o container inicia, antes de a API aceitar requisições:
// sem esta espera, o primeiro teste falharia à toa.
const [nome, url] = process.argv.slice(2);
if (!nome || !url) {
  console.error('Uso: node scripts/aguardar-app.mjs <nome> <url>');
  process.exit(1);
}
const limiteMs = 60_000;
const inicio = Date.now();

while (Date.now() - inicio < limiteMs) {
  try {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    if (resposta.ok) {
      console.log(`${nome} pronto em ${url}`);
      process.exit(0);
    }
  } catch {
    // Ainda subindo: tenta de novo
  }
  await new Promise((resolve) => setTimeout(resolve, 1_000));
}

console.error(`${nome} não respondeu em ${limiteMs / 1000}s (${url}). Veja: npm run app:logs`);
process.exit(1);
