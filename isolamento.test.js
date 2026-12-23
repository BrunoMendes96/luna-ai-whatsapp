// Arranca a demonstração (base de dados em memória) e confirma que as empresas não se cruzam.
import assert from "assert";
import { spawn } from "child_process";

const B = "http://127.0.0.1:3555";
const servidor = spawn(process.execPath, ["demo/run.mjs"], { env: { ...process.env, PORT: "3555", DEMO_DB_PORT: "3997" }, stdio: "ignore" });

async function pedir(caminho, token, corpo, method = corpo ? "POST" : "GET") {
  const r = await fetch(B + caminho, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: corpo && JSON.stringify(corpo)
  });
  return { status: r.status, dados: await r.json().catch(() => null) };
}

const entrar = async (email) => (await pedir("/api/login", null, { email, password: "demo-luna-2026" })).dados.token;

try {
  for (let i = 0; i < 100; i++) {
    if (await fetch(B + "/health").then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const miguel = await entrar("miguel@barbearia.test");
  const rita = await entrar("rita@agulha.test");
  const phone = "351900000001";

  const antes = (await pedir("/api/conversations", miguel)).dados;
  const marcacoes = (await pedir("/api/appointments", miguel)).dados;
  assert.ok(antes.some((c) => c.phone === phone) && marcacoes.length);

  assert.deepEqual((await pedir("/api/conversations", rita)).dados, []);
  assert.deepEqual((await pedir("/api/appointments", rita)).dados, []);

  await pedir("/api/conversations/status", rita, { phone, status: "Perdido" });
  await pedir("/api/conversations/ia", rita, { phone, off: true });
  const mudar = await pedir(`/api/appointments/${marcacoes[0].id}`, rita, { cancelar: true }, "PUT");
  assert.equal(mudar.status, 404);

  const depois = (await pedir("/api/conversations", miguel)).dados.find((c) => c.phone === phone);
  const original = antes.find((c) => c.phone === phone);
  assert.equal(depois.status, original.status);
  assert.equal(depois.ia_off, false);
  assert.equal((await pedir("/api/appointments", miguel)).dados.length, marcacoes.length);

  assert.equal((await pedir("/api/conversations")).status, 401);
  console.log("OK empresas separadas");
} finally {
  servidor.kill();
}
