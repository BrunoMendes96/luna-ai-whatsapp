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
    agent("3", "default_company", "Dono", "dono@luna.test"),
    agent("4", "demo_barbearia", "Miguel", "miguel@barbearia.test")
  ],
  conversations: [], appointments: [], crm_agent_activity: []
};
let next = 1;

// Conversas e marcações inventadas, para a demonstração da barbearia abrir já com vida (sem gastar IA).
const hoje = new Date().toLocaleDateString("sv-SE");
const amanha = new Date(Date.now() + 86400000).toLocaleDateString("sv-SE");
const ha = (min) => new Date(Date.now() - min * 60000).toISOString();

function conversa(phone, customer_name, status, min, falas, unread = 0) {
  falas.forEach(([role, content], i) => db.conversations.push({
    id: next++, company_id: "demo_barbearia", phone, role, content, status, customer_name,
    assigned_to: "Miguel", assigned_to_email: "miguel@barbearia.test", type: "text",
    unread_count: i === falas.length - 1 ? unread : 0,
    created_at: ha(min - i), last_activity: ha(min - i)
  }));
}

conversa("351900000001", "João Pereira", "Novo Lead", 6, [["user", "Boa tarde! Quanto fica corte e barba?"], ["assistant", "Olá, João! Corte e barba fica 20 €. Queres marcar?"], ["user", "Quero. Têm vaga amanhã?"]], 1);
conversa("351900000002", "Sofia Martins", "Aguardando Confirmação", 30, [["user", "Olá, queria cortar o cabelo ao meu filho na quinta às 17h"], ["assistant", "Olá, Sofia! O corte de criança fica 11 €. Vou confirmar a hora com a equipa."]]);
conversa("351900000003", "Rui Alves", "Fechado", 180, [["user", "Posso ir amanhã às 10h?"], ["assistant", "Marcação confirmada 😊 Serviço: Corte de cabelo. Esperamos por ti!"]]);
conversa("351900000007", "Carla Dias", "Em Atendimento", 1700, [["user", "Olá, abrem ao sábado?"], ["assistant", "Olá, Carla! Sim, abrimos ao sábado."]]);
conversa("351900000004", "Marta Costa", "Em Atendimento", 90, [["user", "Fazem desenhos no cabelo?"], ["assistant", "Vou confirmar com a equipa e já te digo."]]);

[["351900000003", "Rui Alves", "Corte de cabelo", `${amanha} 10:00`, 14, 30], ["351900000005", "Pedro Nunes", "Corte e barba", `${hoje} 11:00`, 20, 60], ["351900000006", "Inês Rocha", "Corte de criança", `${hoje} 15:30`, 11, 30]]
  .forEach(([phone, customer_name, service, appointment_date, price, duration]) => db.appointments.push(
    { id: next++, company_id: "demo_barbearia", phone, customer_name, service, appointment_date, price, duration, confirmed: true, created_at: ha(200) }));

const DB_PORT = process.env.DEMO_DB_PORT || 3998;

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const table = url.pathname.split("/").pop();
  let rows = (db[table] ||= []).filter((r) =>
    [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    if (req.method === "POST" && table === "processed_messages" && db[table].some((r) => r.id === JSON.parse(body).id)) {
      res.writeHead(409, { "content-type": "application/json" });
      return res.end(JSON.stringify({ code: "23505", message: "repetida" }));
    }
    if (req.method === "POST") {
      if (table === "company_settings") db[table] = db[table].filter((r) => r.company_id !== JSON.parse(body).company_id);
      rows = [JSON.parse(body)].flat().map((r) => ({ id: next++, created_at: new Date().toISOString(), ...r }));
      db[table].push(...rows);
    }
    if (req.method === "PATCH") rows.forEach((r) => Object.assign(r, JSON.parse(body)));
    if (url.searchParams.get("order")?.includes(".desc")) rows = [...rows].reverse();
    rows = rows.slice(Number(url.searchParams.get("offset")) || 0);
    const limit = Number(url.searchParams.get("limit"));
    if (limit) rows = rows.slice(0, limit);
    const one = req.headers.accept?.includes("vnd.pgrst.object");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(one ? rows[0] ?? null : rows));
  });
}).listen(DB_PORT, "127.0.0.1");

Object.assign(process.env, {
  SIMULATE: "1",
  SUPABASE_URL: `http://127.0.0.1:${DB_PORT}`,
  SUPABASE_KEY: "demo",
  JWT_SECRET: "demo-local",
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || "sem-chave",
  PORT: process.env.PORT || "3000"
});

await import("../server.js");
