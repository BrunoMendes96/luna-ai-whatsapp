// Demonstração: duas empresas fictícias numa base de dados em memória. Não toca no Supabase.
import http from "http";
import dotenv from "dotenv";

dotenv.config(); // só para a chave da IA; o resto é substituído abaixo

const agent = (id, company_id, name, email) =>
  ({ id, company_id, name, email, role: "admin", active: true, password: "demo-luna-2026" });

const db = {
  crm_agents: [
    agent("1", "demo_piercing", "Rita", "rita@agulha.test"),
    agent("2", "demo_estetica", "Carla", "carla@petala.test"),
    agent("3", "default_company", "Dono", "dono@luna.test")
  ],
  conversations: [], appointments: [], crm_agent_activity: []
};
let next = 1;

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const table = url.pathname.split("/").pop();
  let rows = (db[table] ||= []).filter((r) =>
    [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    if (req.method === "POST") {
      if (table === "company_settings") db[table] = db[table].filter((r) => r.company_id !== JSON.parse(body).company_id);
      rows = [JSON.parse(body)].flat().map((r) => ({ id: next++, created_at: new Date().toISOString(), ...r }));
      db[table].push(...rows);
    }
    if (req.method === "PATCH") rows.forEach((r) => Object.assign(r, JSON.parse(body)));
    if (url.searchParams.get("order")?.includes(".desc")) rows = [...rows].reverse();
    const limit = Number(url.searchParams.get("limit"));
    if (limit) rows = rows.slice(0, limit);
    const one = req.headers.accept?.includes("vnd.pgrst.object");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(one ? rows[0] ?? null : rows));
  });
}).listen(3998, "127.0.0.1");

Object.assign(process.env, {
  SIMULATE: "1",
  SUPABASE_URL: "http://127.0.0.1:3998",
  SUPABASE_KEY: "demo",
  JWT_SECRET: "demo-local",
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || "sem-chave",
  PORT: "3000"
});

await import("../server.js");
