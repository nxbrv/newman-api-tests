// Espera o ServeRest responder. `compose up -d` devolve o terminal assim que o container
// inicia, antes de a API aceitar requisições: sem esta espera, o primeiro teste falharia à toa.
const url = `${process.env.BASE_URL ?? 'http://localhost:3100'}/usuarios`;
const limiteMs = 60_000;
const inicio = Date.now();

while (Date.now() - inicio < limiteMs) {
  try {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    if (resposta.ok) {
      console.log(`ServeRest pronto em ${url}`);
      process.exit(0);
    }
  } catch {
    // Ainda subindo: tenta de novo
  }
  await new Promise((resolve) => setTimeout(resolve, 1_000));
}

console.error(`ServeRest não respondeu em ${limiteMs / 1000}s (${url}). Veja: npm run app:logs`);
process.exit(1);
