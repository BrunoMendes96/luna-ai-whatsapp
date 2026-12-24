import express from "express";

import fs from "fs";
import FormData from "form-data";
import multer from "multer";
import axios from "axios";
import dotenv from "dotenv";
import OpenAI from "openai";
import cors from "cors";
import http from "http";
import { AsyncLocalStorage } from "async_hooks";
import { businesses, businessFor, replyPrompt, polir, problemaNaMarcacao, mergeSettings, slotsFor, nextFreeSlots, cleanSettings, normalizeWhen, dentroDaJanela } from "./businesses.js";
import { understandMedia, formatoGravado, paraMp3 } from "./media.js";
import { Server } from "socket.io";
import { createClient } from "@supabase/supabase-js";
import { pedidoDeMarcacao } from "./appointment.js";
import {
  signSession, signMedia, verifyToken, requireAuth, requireAdmin,
  isHash, isWeak, checkPassword, hashPassword, withoutPassword, validSignature, isInline, limiter
} from "./auth.js";

dotenv.config();

if (!process.env.JWT_SECRET) {
  throw new Error("Falta JWT_SECRET no .env");
}

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  // Só o próprio endereço. PANEL_ORIGIN serve para desenvolver o painel à parte.
  cors: { origin: process.env.PANEL_ORIGIN || false }
});

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=31536000"
  });
  // A página só carrega o que vem deste servidor (o simulador da demonstração tem código na própria página).
  if (!req.path.startsWith("/simulador")) {
    res.set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  }
  next();
});
app.use(cors({ origin: process.env.PANEL_ORIGIN || false }));
app.use(express.json({
  limit: "1mb",
  verify: (req, res, buffer) => {
    req.rawBody = buffer;
  }
}));

// Uma conta desativada deixa de ter acesso, mesmo com a sessão ainda dentro do prazo.
async function stillActive(user) {
  const { data, error } = await supabase
    .from("crm_agents")
    .select("role, company_id")
    .eq("email", user.email)
    .eq("active", true)
    .maybeSingle();

  if (error) throw error;
  const same = data && (data.company_id || "default_company") === (user.company_id || "default_company");
  return same ? data : null;
}

app.use("/api", (req, res, next) =>
  req.path === "/login" ? next() : requireAuth(req, res, async () => {
    try {
      const account = await stillActive(req.user);
      if (!account) return res.status(401).json({ error: "Sessão inválida ou expirada" });
      req.user.role = account.role;
      inTenant(req, res, next);
    } catch (error) {
      console.error("ERRO SESSÃO:", error.message);
      res.status(503).json({ error: "Não foi possível confirmar a sessão. Tenta outra vez." });
    }
  })
);

async function savedSettings(id = companyId()) {
  const { data, error } = await supabase
    .from("company_settings")
    .select("data")
    .eq("company_id", id)
    .maybeSingle();

  if (error) throw error;
  return data?.data || {};
}

async function saveSettings(data, id = companyId()) {
  const { error } = await supabase
    .from("company_settings")
    .upsert({ company_id: id, data, updated_at: new Date().toISOString() });

  if (error) throw error;
}

async function getBusiness() {
  const saved = await savedSettings().catch((e) => {
    console.error("ERRO DEFINIÇÕES:", e.message);
    return {};
  });
  return mergeSettings(companyId(), saved);
}

// Cada empresa responde pelo seu número; só a Luna usa o número do .env.
async function whatsappNumber() {
  const own = (await savedSettings()).phoneNumberId;
  const id = own || (companyId() === "default_company" ? process.env.PHONE_NUMBER_ID : "");
  if (!id) throw new Error("Esta empresa ainda não tem o WhatsApp ligado");
  return id;
}

async function allSettings() {
  const { data, error } = await supabase.from("company_settings").select("company_id, data");
  if (error) throw error;
  return data || [];
}

// A que empresa pertence o número que recebeu a mensagem.
async function companyForNumber(numberId) {
  if (!numberId) return "default_company";
  const found = (await allSettings()).find((r) => r.data?.phoneNumberId === numberId);
  if (found) return found.company_id;
  return numberId === process.env.PHONE_NUMBER_ID ? "default_company" : null;
}

async function companyAppointments() {
  const { data, error } = await tudo(supabase
    .from("appointments")
    .select("*")
    .eq("company_id", companyId()).order("created_at", { ascending: true }));

  if (error) throw error;
  return data || [];
}

async function aiPrompt(history) {
  const business = await getBusiness();
  return replyPrompt(business, history, nextFreeSlots(business, await companyAppointments()));
}

// O dono de um lead é o atendente da mensagem mais recente.
async function ownerOf(phone) {
  const { data, error } = await supabase
    .from("conversations")
    .select("assigned_to, assigned_to_email")
    .eq("company_id", companyId())
    .eq("phone", phone)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) throw error;
  return data?.[0];
}

async function ownPhones(email) {
  const { data, error } = await tudo(supabase
    .from("conversations")
    .select("phone, assigned_to_email")
    .eq("company_id", companyId())
    .order("created_at", { ascending: true }));

  if (error) throw error;

  const owners = new Map(data.map((item) => [item.phone, item.assigned_to_email]));
  return new Set([...owners].filter(([, owner]) => owner === email).map(([phone]) => phone));
}

async function requireLead(req, res, next) {
  if (req.user.role === "admin") return next();

  try {
    const owner = await ownerOf(req.body.phone);
    if (owner?.assigned_to_email === req.user.email) return next();
    res.status(403).json({ error: "Este lead não é teu" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
}

io.use(async (socket, next) => {
  const user = verifyToken(socket.handshake.auth?.token);
  const account = user && await stillActive(user).catch(() => null);
  if (account) socket.user = { ...user, role: account.role };
  next(account ? undefined : new Error("unauthorized"));
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

// O Supabase devolve no máximo 1000 linhas por pedido: isto pede as seguintes até acabar.
async function tudo(consulta) {
  const data = [];
  for (let inicio = 0; ; inicio += 1000) {
    const parte = await consulta.range(inicio, inicio + 999);
    if (parte.error) return parte;
    data.push(...(parte.data || []));
    if ((parte.data || []).length < 1000) return { data, error: null };
  }
}

const processedMessages = new Set();
const activeAgents = {};
const tenant = new AsyncLocalStorage();
const companyId = () => tenant.getStore() || "default_company";
const inTenant = (req, res, next) => tenant.run(req.user.company_id || "default_company", next);
const room = (name) => `${companyId()}:${name}`;

io.on("connection", (socket) => {
  const company = socket.user.company_id || "default_company";
  socket.join(`${company}:${socket.user.role === "admin" ? "admin" : "agent"}`);
  socket.join(company);

  console.log("Painel conectado:", socket.id);

  socket.on("panel_online", async () => {
    const userEmail = socket.user.email;
    activeAgents[socket.id] = userEmail;

    if (userEmail) {
      await supabase
        .from("crm_agents")
        .update({ online: true })
        .eq("company_id", company)
        .eq("email", userEmail);
    }

    for (const [id, room] of io.sockets.adapter.rooms) {
      if (!io.sockets.sockets.has(id) && !id.includes(":")) io.to(id).emit("online_agents", Object.fromEntries([...room].map((s) => [s, activeAgents[s]])));
    }
  });

  socket.on("lead_opened", (data) => {
    io.to(`${company}:admin`).emit("lead_selected", data);
  });

  socket.on("user_typing", (data) => {
    io.to(`${company}:admin`).emit("typing", data);
  });

  socket.emit("connected", {
    success: true
  });

  socket.on("disconnect", async () => {
    const userEmail = activeAgents[socket.id];

    if (userEmail) {
      await supabase
        .from("crm_agents")
        .update({ online: false })
        .eq("company_id", company)
        .eq("email", userEmail);
    }

    delete activeAgents[socket.id];

    for (const [id, room] of io.sockets.adapter.rooms) {
      if (!io.sockets.sockets.has(id) && !id.includes(":")) io.to(id).emit("online_agents", Object.fromEntries([...room].map((s) => [s, activeAgents[s]])));
    }

    console.log("Painel desconectado:", socket.id);
  });
});

// Só o admin recebe os dados; atendentes recebem o aviso e recarregam a sua lista filtrada.
function emitRealtime(event, data) {
  io.to(room("admin")).emit(event, data);
  io.to(room("agent")).emit(event, {});
}

// O painel compilado é servido pelo mesmo endereço do servidor.
app.use(express.static("painel/dist", { extensions: ["html"] })); // /privacidade

// Um vigia externo chama isto para o alojamento grátis e o Supabase não adormecerem.
app.get("/health", async (req, res) => {
  const { error } = await supabase.from("crm_agents").select("id").limit(1);
  res.sendStatus(error ? 503 : 200);
});

app.get("/", (req, res) => {
  res.send("Luna AI Enterprise online");
});

async function getDefaultAgent() {
  const { data } = await supabase
    .from("crm_agents")
    .select("*")
    .eq("company_id", companyId())
    .eq("active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .single();

  return data || {
    name: "Admin",
    email: (process.env.ADMIN_EMAIL || "")
  };
}

async function getLeastBusyAgent() {
  const { data: agents } = await supabase
    .from("crm_agents")
    .select("*")
    .eq("company_id", companyId())
    .eq("active", true)
    .order("created_at", { ascending: true });

  if (!agents || agents.length === 0) {
    return getDefaultAgent();
  }

  const { data: conversations } = await tudo(supabase
    .from("conversations")
    .select("phone, assigned_to_email")
    .eq("company_id", companyId()).order("created_at", { ascending: true }));

  const loadByEmail = {};

  agents.forEach((agent) => {
    loadByEmail[agent.email] = 0;
  });

  const uniquePhones = new Set();

  (conversations || []).forEach((item) => {
    const key = `${item.phone}-${item.assigned_to_email}`;

    if (
      !uniquePhones.has(key) &&
      loadByEmail[item.assigned_to_email] !== undefined
    ) {
      uniquePhones.add(key);
      loadByEmail[item.assigned_to_email] += 1;
    }
  });

  return agents.reduce((leastBusy, agent) => {
    const currentLoad = loadByEmail[agent.email] || 0;
    const leastLoad = loadByEmail[leastBusy.email] || 0;

    return currentLoad < leastLoad ? agent : leastBusy;
  }, agents[0]);
}

async function logAgentActivity({
  agent_email = "",
  agent_name = "",
  action = "",
  phone = "",
  metadata = {}
}) {
  try {
    await supabase.from("crm_agent_activity").insert({
      company_id: companyId(),
      agent_email,
      agent_name,
      action,
      phone,
      metadata
    });
  } catch (error) {
    console.error("ERRO LOG ACTIVITY:", error.message);
  }
}

async function getAgentsDashboard() {
  const { data: agents, error: agentsError } = await supabase
    .from("crm_agents")
    .select("*")
    .eq("company_id", companyId())
    .eq("active", true)
    .order("created_at", { ascending: true });

  if (agentsError) throw agentsError;

  const { data: conversations, error: conversationsError } = await tudo(supabase
    .from("conversations")
    .select("phone, status, assigned_to, assigned_to_email, unread_count")
    .eq("company_id", companyId()).order("created_at", { ascending: true }));

  if (conversationsError) throw conversationsError;

  const { data: appointments, error: appointmentsError } = await tudo(supabase
    .from("appointments")
    .select("phone, price, confirmed")
    .eq("company_id", companyId())
    .eq("confirmed", true).order("created_at", { ascending: true }));
  appointments?.splice(0, appointments.length, ...appointments.filter((a) => a.phone !== "bloqueio"));

  if (appointmentsError) throw appointmentsError;

  const groupedLeads = {};
  const groupedAppointments = {};

  (conversations || []).forEach((item) => {
    if (!item.phone || groupedLeads[item.phone]) return;
    groupedLeads[item.phone] = item;
  });

  (appointments || []).forEach((item) => {
    if (!groupedAppointments[item.phone]) {
      groupedAppointments[item.phone] = [];
    }

    groupedAppointments[item.phone].push(item);
  });

  return (agents || []).map((agent) => {
    const leads = Object.values(groupedLeads).filter(
      (item) => item.assigned_to_email === agent.email
    );

    const closed = leads.filter((item) => item.status === "Fechado").length;

    const activeLeads = leads.filter(
      (item) => !["Fechado", "Perdido"].includes(item.status || "Novo Lead")
    ).length;

    const unread = leads.reduce((total, item) => {
      return total + Number(item.unread_count || 0);
    }, 0);

    const revenue = leads.reduce((total, lead) => {
      const leadAppointments = groupedAppointments[lead.phone] || [];

      return (
        total +
        leadAppointments.reduce((sum, appointment) => {
          return sum + Number(appointment.price || 0);
        }, 0)
      );
    }, 0);

    const commissionRate = Number(agent.commission_rate || 0);
    const monthlyGoal = Number(agent.monthly_goal || 0);
    const commission = (revenue * commissionRate) / 100;
    const goalProgress =
      monthlyGoal > 0 ? Math.min(100, Math.round((revenue / monthlyGoal) * 100)) : 0;

    return {
      id: agent.id,
      name: agent.name,
      email: agent.email,
      role: agent.role,
      online: agent.online,
      commission_rate: commissionRate,
      monthly_goal: monthlyGoal,
      leads_total: leads.length,
      active_leads: activeLeads,
      closed_leads: closed,
      unread_messages: unread,
      revenue,
      commission,
      goal_progress: goalProgress
    };
  });
}

async function saveMessage(phone, role, content, extra = {}) {
  const owner = extra.assignedAgent ? null : await ownerOf(phone);
  const assignedAgent = extra.assignedAgent ||
    (owner?.assigned_to_email
      ? { name: owner.assigned_to, email: owner.assigned_to_email }
      : await getLeastBusyAgent());

  const { data, error } = await supabase
    .from("conversations")
    .insert({
      company_id: companyId(),
      phone,
      role,
      content,
      type: extra.type || "text",
      media_url: extra.media_url || "",
      media_mime_type: extra.media_mime_type || "",
      media_filename: extra.media_filename || "",
      profile_name: extra.profile_name || "",
      profile_picture: extra.profile_picture || "",
      tags: extra.tags || "",
      ai_suggestion: extra.ai_suggestion || "",
      assigned_to: extra.assigned_to || assignedAgent?.name || "Admin",
      assigned_to_email:
        extra.assigned_to_email ||
        assignedAgent?.email ||
        (process.env.ADMIN_EMAIL || ""),
      priority: extra.priority || "Quente",
      last_activity: new Date().toISOString(),
      unread_count: role === "user" ? 1 : 0
    })
    .select()
    .single();

  if (error) {
    console.error("ERRO SAVE MESSAGE:", error.message);
  }

  emitRealtime("new_message", {
    phone,
    role,
    content,
    ...extra
  });

  return data;
}

const JANELA_FECHADA =
  "Este cliente não escreve há mais de 24 horas e a Meta não entrega a mensagem. Espera que ele escreva ou liga-lhe.";

async function janelaAberta(phone) {
  const { data, error } = await supabase
    .from("conversations")
    .select("created_at")
    .eq("company_id", companyId())
    .eq("phone", phone)
    .eq("role", "user")
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) throw error;
  return dentroDaJanela(data?.[0]?.created_at);
}

async function getHistory(phone) {
  const { data } = await supabase
    .from("conversations")
    .select("role, content")
    .eq("company_id", companyId())
    .eq("phone", phone)
    .order("created_at", {
      ascending: false
    })
    .limit(12);

  return (data || []).reverse();
}

async function generateSummary(phone) {
  const history = await getHistory(phone);

  if (history.length < 4) return "";

  const response = await openai.responses.create({
    model: process.env.AI_MODEL || "gpt-4.1-mini",
    input: `
Resuma esta conversa em 1 frase curta para CRM.

Histórico:
${JSON.stringify(history)}
`
  });

  const summary = response.output_text || "";

  await supabase
    .from("conversations")
    .update({
      summary,
      last_activity: new Date().toISOString()
    })
    .eq("company_id", companyId())
    .eq("phone", phone);

  emitRealtime("conversation_summary", {
    phone,
    summary
  });

  return summary;
}

async function generateSuggestion(phone) {
  const history = await getHistory(phone);

  if (history.length < 2) return "";

  const response = await openai.responses.create({
    model: process.env.AI_MODEL || "gpt-4.1-mini",
    input: `${await aiPrompt(history)}

Sugere a próxima mensagem que o atendente pode enviar. Só podes falar de serviços e preços que estão na lista acima; para o resto, diz que vais confirmar. Responde só com a mensagem.`
  });

  const suggestion = response.output_text || "";

  await supabase
    .from("conversations")
    .update({
      ai_suggestion: suggestion,
      last_activity: new Date().toISOString()
    })
    .eq("company_id", companyId())
    .eq("phone", phone);

  emitRealtime("ai_suggestion", {
    phone,
    suggestion
  });

  return suggestion;
}

async function sendWhatsAppMessage(to, text) {
  if (process.env.SIMULATE === "1") return;

  await axios.post(
    `https://graph.facebook.com/v20.0/${await whatsappNumber()}/messages`,
    {
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: {
        body: text
      }
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
        "Content-Type": "application/json"
      }
    }
  );
}

// Na demonstração os ficheiros do simulador ficam em memória, em vez de virem da Meta.
const simMedia = new Map();

async function downloadMedia(mediaId) {
  if (simMedia.has(mediaId)) return simMedia.get(mediaId);

  const url = await getWhatsAppMediaUrl(mediaId);
  const response = await axios.get(url, {
    responseType: "arraybuffer",
    maxContentLength: 16 * 1024 * 1024,
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }
  });
  return { buffer: Buffer.from(response.data), mime: response.headers["content-type"] };
}

async function getWhatsAppMediaUrl(mediaId) {
  const response = await axios.get(
    `https://graph.facebook.com/v20.0/${mediaId}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`
      }
    }
  );

  return response.data?.url || "";
}

app.get("/api/media/:mediaId", async (req, res) => {
  try {
    const { mediaId } = req.params;

    if (!/^[A-Za-z0-9_-]+$/.test(mediaId)) return res.sendStatus(400);

    const { data: rows, error: rowsError } = await supabase
      .from("conversations")
      .select("phone")
      .eq("company_id", companyId())
      .eq("media_url", mediaId)
      .limit(1);

    if (rowsError) throw rowsError;
    if (!rows.length) return res.sendStatus(404);

    if (req.user.role !== "admin") {
      const owner = await ownerOf(rows[0].phone);
      if (owner?.assigned_to_email !== req.user.email) return res.sendStatus(403);
    }

    const media = await downloadMedia(mediaId);

    const inline = isInline(media.mime);
    res.setHeader("Content-Type", inline ? media.mime : "application/octet-stream");
    if (!inline) res.setHeader("Content-Disposition", "attachment");
    res.send(media.buffer);
  } catch (error) {
    console.error("ERRO MEDIA:", error.response?.data || error.message);

    res.status(500).json({
      error: "Erro ao carregar mídia"
    });
  }
});

// Só vale um nome que esteja na equipa da empresa.
const profissional = (business, nome) => (business.profissionais?.includes(nome) ? nome : "");

const loginTries = limiter(10, 15 * 60 * 1000);
const passwordTries = limiter(10, 15 * 60 * 1000);

// Cada pessoa muda a sua palavra-passe quando quiser; pede a atual. 400 e não 401, para o painel não sair.
app.post("/api/password", async (req, res) => {
  try {
    const { atual, nova } = req.body;
    const who = req.user.email;
    if (passwordTries.blocked(who)) return res.status(429).json({ error: "Muitas tentativas. Espera 15 minutos." });
    if (isWeak(nova) || nova === atual) return res.status(400).json({ error: "A nova precisa de 8 ou mais caracteres e de ser diferente da atual" });

    const { data, error } = await supabase.from("crm_agents").select("*").eq("email", who).eq("active", true).single();
    if (error || !data || !(await checkPassword(atual, data.password))) {
      passwordTries.fail(who);
      return res.status(400).json({ error: "A palavra-passe atual não está certa" });
    }
    const { error: falha } = await supabase.from("crm_agents").update({ password: await hashPassword(nova) }).eq("id", data.id);
    if (falha) return res.status(500).json({ error: "Não foi possível guardar a palavra-passe" });
    passwordTries.reset(who);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
const emailTries = limiter(50, 15 * 60 * 1000);

app.post("/api/login", async (req, res) => {
  try {
    const { email, password, newPassword } = req.body;
    const who = String(email || "").toLowerCase();
    const from = `${who}|${req.ip}`;

    if (loginTries.blocked(from) || emailTries.blocked(who)) {
      return res.status(429).json({ error: "Muitas tentativas. Espera 15 minutos." });
    }

    const { data, error } = await supabase
      .from("crm_agents")
      .select("*")
      .eq("email", email)
      .eq("active", true)
      .single();

    if (error || !data || !(await checkPassword(password, data.password))) {
      loginTries.fail(from);
      emailTries.fail(who);
      return res.status(401).json({
        error: "Email ou palavra-passe inválidos"
      });
    }

    loginTries.reset(from);
    const companyKey = data.company_id || "default_company";
    const saved = await savedSettings(companyKey).catch(() => ({}));
    const provisional = saved.mudarSenha === data.email;
    const mustChange = provisional || isWeak(password);

    if (mustChange && (isWeak(newPassword) || newPassword === password)) {
      return res.status(403).json({
        mustChangePassword: true,
        error: "Define uma palavra-passe nova, com pelo menos 8 caracteres"
      });
    }

    if (mustChange || !isHash(data.password)) {
      const { error: hashError } = await supabase
        .from("crm_agents")
        .update({ password: await hashPassword(mustChange ? newPassword : password) })
        .eq("id", data.id);

      if (hashError) {
        console.error("ERRO HASH SENHA:", hashError.message);
        if (mustChange) return res.status(500).json({ error: "Não foi possível guardar a senha" });
      } else if (provisional) {
        const { mudarSenha, ...rest } = saved;
        await saveSettings(rest, companyKey);
      }
    }

    await tenant.run(data.company_id || "default_company", () => logAgentActivity({
      agent_email: data.email,
      agent_name: data.name,
      action: "login",
      metadata: {
        role: data.role
      }
    }));

    res.json({
      success: true,
      token: signSession(data),
      mediaToken: signMedia(data),
      user: {
        id: data.id,
        name: data.name,
        email: data.email,
        role: data.role,
        company: mergeSettings(companyKey, saved).nome,
        theme: businessFor(data.company_id).tema,
        owner: data.role === "admin" && companyKey === "default_company"
      }
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.get("/api/dashboard/agents", requireAdmin, async (req, res) => {
  try {
    const dashboard = await getAgentsDashboard();

    res.json(dashboard);
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.get("/api/agent/activity", async (req, res) => {
  try {
    const agent_email = req.user.role === "admin" ? req.query.agent_email : req.user.email;

    let query = supabase
      .from("crm_agent_activity")
      .select("*")
      .eq("company_id", companyId())
      .order("created_at", { ascending: false })
      .limit(100);

    if (agent_email) {
      query = query.eq("agent_email", agent_email);
    }

    const { data, error } = await query;

    if (error) {
      return res.status(500).json({
        error: error.message
      });
    }

    res.json(data || []);
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.get("/api/agents", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("crm_agents")
      .select("*")
      .eq("company_id", companyId())
      .eq("active", true)
      .order("created_at", { ascending: true });

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    res.json((data || []).map(withoutPassword));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/agents", requireAdmin, async (req, res) => {
  try {
    const { name, email, role = "agent" } = req.body;
    const password = String(req.body.password || "").trim();

    if (!name || !email || !["admin", "agent"].includes(role)) {
      return res.status(400).json({
        error: "Nome e email são obrigatórios"
      });
    }

    if (isWeak(password)) {
      return res.status(400).json({ error: "A palavra-passe precisa de 8 ou mais caracteres" });
    }

    const { data, error } = await supabase
      .from("crm_agents")
      .insert({
        company_id: companyId(),
        name,
        email,
        password: await hashPassword(password),
        role,
        active: true,
        online: false
      })
      .select()
      .single();

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    emitRealtime("agents_updated", withoutPassword(data));

    res.json(withoutPassword(data));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/conversations/assign", requireAdmin, async (req, res) => {
  try {
    const { phone, assigned_to, assigned_to_email } = req.body;

    if (!phone || !assigned_to || !assigned_to_email) {
      return res.status(400).json({
        error: "phone, assigned_to e assigned_to_email são obrigatórios"
      });
    }

    const { error } = await supabase
      .from("conversations")
      .update({
        assigned_to,
        assigned_to_email,
        last_activity: new Date().toISOString()
      })
      .eq("company_id", companyId())
      .eq("phone", phone);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    await logAgentActivity({
      agent_email: assigned_to_email,
      agent_name: assigned_to,
      action: "lead_assigned",
      phone,
      metadata: {
        assigned_to,
        assigned_to_email
      }
    });

    emitRealtime("conversation_assigned", {
      phone,
      assigned_to,
      assigned_to_email
    });

    emitRealtime("conversation_updated", { phone });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/conversations/auto-assign", requireAdmin, async (req, res) => {
  try {
    const { phone } = req.body;

    if (!phone) {
      return res.status(400).json({ error: "phone é obrigatório" });
    }

    const agent = await getLeastBusyAgent();

    const { error } = await supabase
      .from("conversations")
      .update({
        assigned_to: agent.name,
        assigned_to_email: agent.email,
        last_activity: new Date().toISOString()
      })
      .eq("company_id", companyId())
      .eq("phone", phone);

    if (error) {
      return res.status(500).json({ error: error.message });
    }

    await logAgentActivity({
      agent_email: agent.email,
      agent_name: agent.name,
      action: "lead_auto_assigned",
      phone,
      metadata: {
        assigned_to: agent.name,
        assigned_to_email: agent.email
      }
    });

    emitRealtime("conversation_assigned", {
      phone,
      assigned_to: agent.name,
      assigned_to_email: agent.email
    });

    emitRealtime("conversation_updated", { phone });

    res.json({
      success: true,
      agent: withoutPassword(agent)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/conversations", async (req, res) => {
  const { data, error } = await tudo(supabase
    .from("conversations")
    .select("*")
    .eq("company_id", companyId())
    .order("created_at", { ascending: true }));

  if (error) {
    return res.status(500).json({
      error: error.message
    });
  }

  const grouped = {};

  data.forEach((item) => {
    if (!grouped[item.phone]) {
      grouped[item.phone] = {
        phone: item.phone,
        status: item.status || "Novo Lead",
        ia_off: Boolean(item.ia_off),
        customer_name: item.customer_name || "",
        notes: item.notes || "",
        profile_name: item.profile_name || "",
        profile_picture: item.profile_picture || "",
        summary: item.summary || "",
        tags: item.tags || "",
        ai_suggestion: item.ai_suggestion || "",
        assigned_to: item.assigned_to || "Admin",
        assigned_to_email: item.assigned_to_email || (process.env.ADMIN_EMAIL || ""),
        priority: item.priority || "Quente",
        last_activity: item.last_activity || item.created_at,
        unread_count: 0,
        history: []
      };
    }

    grouped[item.phone].history.push({
      role: item.role,
      content: item.content,
      created_at: item.created_at,
      type: item.type || "text",
      media_url: item.media_url || "",
      media_mime_type: item.media_mime_type || "",
      media_filename: item.media_filename || ""
    });

    grouped[item.phone].unread_count += item.unread_count || 0;

    if (item.summary) grouped[item.phone].summary = item.summary;
    if (item.ai_suggestion) grouped[item.phone].ai_suggestion = item.ai_suggestion;
    if (item.tags) grouped[item.phone].tags = item.tags;
    if (item.assigned_to) grouped[item.phone].assigned_to = item.assigned_to;
    if (item.assigned_to_email) {
      grouped[item.phone].assigned_to_email = item.assigned_to_email;
    }
    if (item.priority) grouped[item.phone].priority = item.priority;
    if (item.last_activity) grouped[item.phone].last_activity = item.last_activity;
  });

  const list = Object.values(grouped);
  for (const item of list) item.pedido = pedidoDeMarcacao(item.history);

  res.json(
    req.user.role === "admin"
      ? list
      : list.filter((item) => item.assigned_to_email === req.user.email)
  );
});

app.post("/api/conversations/ia", requireLead, async (req, res) => {
  const { phone, off } = req.body;
  if (typeof off !== "boolean") return res.status(400).json({ error: "Indica se a IA fica ligada ou desligada" });

  const { error } = await supabase
    .from("conversations")
    .update({ ia_off: off })
    .eq("company_id", companyId())
    .eq("phone", phone);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

app.post("/api/conversations/status", requireLead, async (req, res) => {
  const { phone, status } = req.body;
  if (!["Novo Lead", "Em Atendimento", "Aguardando Confirmação", "Fechado", "Perdido"].includes(status)) {
    return res.status(400).json({ error: "Estado desconhecido" });
  }

  const { error } = await supabase
    .from("conversations")
    .update({
      status,
      last_activity: new Date().toISOString()
    })
    .eq("company_id", companyId())
    .eq("phone", phone);
  if (error) return res.status(500).json({ error: "Não foi possível guardar" });

  await logAgentActivity({
    action: "status_updated",
    phone,
    metadata: {
      status
    }
  });

  emitRealtime("conversation_updated", {
    phone,
    status
  });

  res.json({ success: true });
});

app.post("/api/conversations/details", requireLead, async (req, res) => {
  const { phone, customer_name, notes } = req.body;

  const { error } = await supabase
    .from("conversations")
    .update({
      customer_name,
      notes,
      last_activity: new Date().toISOString()
    })
    .eq("company_id", companyId())
    .eq("phone", phone);
  if (error) return res.status(500).json({ error: "Não foi possível guardar" });

  await logAgentActivity({
    action: "details_updated",
    phone,
    metadata: {
      customer_name
    }
  });

  emitRealtime("conversation_updated", {
    phone
  });

  res.json({ success: true });
});

app.post("/api/conversations/tags", requireLead, async (req, res) => {
  const { phone, tags } = req.body;

  const { error } = await supabase
    .from("conversations")
    .update({
      tags,
      last_activity: new Date().toISOString()
    })
    .eq("company_id", companyId())
    .eq("phone", phone);
  if (error) return res.status(500).json({ error: "Não foi possível guardar" });

  await logAgentActivity({
    action: "tags_updated",
    phone,
    metadata: {
      tags
    }
  });

  emitRealtime("conversation_updated", {
    phone,
    tags
  });

  res.json({ success: true });
});

app.post("/api/conversations/read", requireLead, async (req, res) => {
  const { phone } = req.body;

  const { error } = await supabase
    .from("conversations")
    .update({
      unread_count: 0,
      last_activity: new Date().toISOString()
    })
    .eq("company_id", companyId())
    .eq("phone", phone);
  if (error) return res.status(500).json({ error: "Não foi possível guardar" });

  emitRealtime("conversation_updated", {
    phone
  });

  res.json({ success: true });
});

app.post("/api/ai-suggestion", requireLead, async (req, res) => {
  try {
    const { phone } = req.body;

    const suggestion = await generateSuggestion(phone);
    await generateSummary(phone).catch((e) => console.error("ERRO IA:", e.message));

    res.json({
      suggestion
    });
  } catch (error) {
    console.error("ERRO IA:", error.message);
    res.status(503).json({ error: "A IA não respondeu (pode ser o limite do plano grátis). Tenta daqui a uns minutos." });
  }
});

app.get("/webhook", (req, res) => {
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;

  if (expected && req.query["hub.verify_token"] === expected) {
    return res.type("text/plain").send(String(req.query["hub.challenge"]));
  }

  res.sendStatus(403);
});

app.post("/webhook", async (req, res) => {
  if (!validSignature(req.rawBody, req.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) {
    console.error("WEBHOOK RECUSADO: assinatura não confere (WHATSAPP_APP_SECRET)");
    return res.sendStatus(401);
  }

  const value = req.body.entry?.[0]?.changes?.[0]?.value;
  const numberId = value?.metadata?.phone_number_id;
  // Responde já: se a Meta esperar pela IA, volta a enviar a mesma mensagem.
  res.sendStatus(200);

  const company = await companyForNumber(numberId).catch((e) => {
    console.error("ERRO DEFINIÇÕES:", e.message);
    return null;
  });
  if (!company) return console.error("MENSAGEM IGNORADA: sem empresa para o número", numberId);

  await tenant.run(company, () => handleIncoming(value));
});

async function handleIncoming(value) {
  try {
    const message = value?.messages?.[0];
    const contact = value?.contacts?.[0];

    console.log("Webhook recebido");

    if (!message) {
      // Só o código e o motivo: sem o número do cliente nos registos.
      for (const { errors } of value?.statuses || []) {
        if (!errors) continue;
        console.error("ERRO ENTREGA:", JSON.stringify(errors));
        emitRealtime("delivery_error", { code: errors[0]?.code });
      }
      return;
    }

    const messageId = message.id;
    const from = message.from;


    emitRealtime("online_users", { [from]: true });

    if (processedMessages.has(messageId)) {
      return;
    }

    processedMessages.add(messageId);

    const { error: repetida } = await supabase.from("processed_messages").insert({ id: messageId });
    if (repetida?.code === "23505") return;
    if (repetida) console.error("ERRO REPETIDAS:", repetida.message); // em caso de dúvida, responde

    const profileName = contact?.profile?.name || "";

    let userText = "";
    let messageType = message.type || "text";
    let mediaUrl = "";
    let mediaMimeType = "";
    let mediaFilename = "";

    if (message.type === "text") {
      userText = message.text.body.trim();
    }

    if (message.type === "image") {
      userText = "Cliente enviou uma imagem.";
      mediaUrl = message.image?.id || "";
      mediaMimeType = message.image?.mime_type || "image/jpeg";
    }

    if (message.type === "audio") {
      userText = "Cliente enviou um áudio.";
      mediaUrl = message.audio?.id || "";
      mediaMimeType = message.audio?.mime_type || "audio/ogg";
    }

    if (message.type === "document") {
      userText = "Cliente enviou um documento.";
      mediaUrl = message.document?.id || "";
      mediaMimeType = message.document?.mime_type || "";
      mediaFilename = message.document?.filename || "documento";
    }

    if (!userText) {
      return;
    }

    if ((message.type === "audio" || message.type === "image") && mediaUrl) {
      try {
        const media = await downloadMedia(mediaUrl);
        const content = await understandMedia(openai, message.type, media.buffer, mediaMimeType);
        const caption = message.image?.caption ? `\nLegenda: ${message.image.caption}` : "";
        if (content) userText = `[${message.type === "audio" ? "Áudio" : "Foto"}] ${content}${caption}`;
      } catch (e) {
        console.error("ERRO MEDIA IA:", e.message); // fica o aviso genérico
      }
    }

    emitRealtime("typing", {
      phone: from,
      typing: true
    });

    const current = await ownerOf(from);
    const assignedAgent = current?.assigned_to_email
      ? { name: current.assigned_to, email: current.assigned_to_email }
      : await getLeastBusyAgent();

    await saveMessage(from, "user", userText, {
      type: messageType,
      media_url: mediaUrl,
      media_mime_type: mediaMimeType,
      media_filename: mediaFilename,
      profile_name: profileName,
      assignedAgent
    });

    const history = await getHistory(from);

    const pedido = pedidoDeMarcacao(history);

    if (pedido.novo && pedido.data && pedido.hora) {
      await supabase
        .from("conversations")
        .update({
          status: "Aguardando Confirmação",
          last_activity: new Date().toISOString()
        })
        .eq("company_id", companyId())
        .eq("phone", from);
    }

    // IA OFF neste contacto: responde só a pessoa. O interruptor fica na primeira linha, como o estado.
    const { data: primeira } = await supabase
      .from("conversations")
      .select("ia_off")
      .eq("company_id", companyId())
      .eq("phone", from)
      .order("created_at", { ascending: true })
      .limit(1);

    if (primeira?.[0]?.ia_off) {
      emitRealtime("typing", { phone: from, typing: false });
      return;
    }

    const response = await openai.responses.create({
      model: process.env.AI_MODEL || "gpt-4.1-mini",
      input: await aiPrompt(history)
    }).catch((e) => {
      console.error("ERRO IA:", e.message);
      return {}; // sem IA, segue a resposta de reserva
    });

    const reply = polir(
      response.output_text ||
      "Obrigada pela mensagem 😊 Vou verificar e já te respondo."
    );

    await saveMessage(from, "assistant", reply, {
      assignedAgent
    });

    await sendWhatsAppMessage(from, reply);

    // Resumo e sugestão só quando o atendente pede (poupa IA); a sugestão antiga deixa de valer.
    await supabase.from("conversations").update({ ai_suggestion: "" }).eq("company_id", companyId()).eq("phone", from);

    emitRealtime("typing", {
      phone: from,
      typing: false
    });

    return;
  } catch (error) {
    console.error("ERRO NO WEBHOOK:", error.response?.data || error.message);

    return;
  }
}

app.get("/api/settings", async (req, res) => {
  try {
    const { nome, ramo, telefone = "", whatsapp = "", morada, horario, precos, fechados = [], profissionais = [], phoneNumberId } = await getBusiness();
    const whatsappLigado = Boolean(phoneNumberId || (companyId() === "default_company" && process.env.PHONE_NUMBER_ID));
    res.json({ nome, ramo, telefone, whatsapp, whatsappLigado, morada, horario, precos, fechados, profissionais });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/settings", requireAdmin, async (req, res) => {
  let data;
  try {
    data = cleanSettings(req.body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  try {
    // O que o painel não edita (o número de WhatsApp) mantém-se.
    await saveSettings({ ...(await savedSettings()), ...data });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Conversa de teste no painel: responde como no WhatsApp, sem guardar nem enviar nada.
app.post("/api/teste", requireAdmin, async (req, res) => {
  const history = (Array.isArray(req.body.history) ? req.body.history : []).slice(-12).map((m) => ({
    role: m?.role === "assistant" ? "assistant" : "user",
    content: String(m?.content || "").slice(0, 500)
  }));
  if (history.at(-1)?.role !== "user") return res.status(400).json({ error: "Escreve uma mensagem" });

  try {
    const response = await openai.responses.create({
      model: process.env.AI_MODEL || "gpt-4.1-mini",
      input: await aiPrompt(history)
    });
    res.json({ reply: polir(response.output_text || "") });
  } catch (error) {
    console.error("ERRO IA TESTE:", error.message);
    res.status(503).json({ error: "A IA não respondeu (pode ser o limite diário). Tenta daqui a uns minutos." });
  }
});

// Só o dono da plataforma (admin da Luna) cria e liga clientes.
const requireOwner = (req, res, next) =>
  req.user.role === "admin" && companyId() === "default_company"
    ? next()
    : res.status(403).json({ error: "Apenas o dono" });

app.get("/api/clientes", requireOwner, async (req, res) => {
  try {
    const settings = (await allSettings()).filter((r) => r.company_id.startsWith("c_"));
    const { data: agents, error } = await supabase.from("crm_agents").select("company_id, email, created_at").order("created_at", { ascending: true });
    if (error) throw error;

    res.json(settings.map((r) => ({
      id: r.company_id,
      nome: r.data.nome,
      email: agents.find((a) => a.company_id === r.company_id)?.email || "",
      phoneNumberId: r.data.phoneNumberId || "",
      whatsapp: r.data.whatsapp || ""
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/clientes", requireOwner, async (req, res) => {
  const nome = String(req.body.nome || "").trim().slice(0, 60);
  const ramo = String(req.body.ramo || "").trim().slice(0, 100);
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "").trim();

  if (!nome || !ramo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Preenche o nome, o que faz e um email válido" });
  }
  if (isWeak(password)) return res.status(400).json({ error: "A palavra-passe precisa de 8 ou mais caracteres" });

  try {
    const id = `c_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const { error } = await supabase.from("crm_agents").insert({
      company_id: id, name: nome, email, role: "admin", active: true, online: false,
      password: await hashPassword(password)
    });
    if (error?.code === "23505") return res.status(409).json({ error: "Já existe uma conta com esse email" });
    if (error) throw error;

    try {
      await saveSettings({ nome, ramo, mudarSenha: email }, id);
    } catch (settingsError) {
      await supabase.from("crm_agents").delete().eq("company_id", id);
      throw settingsError;
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/clientes/:id/numero", requireOwner, async (req, res) => {
  const phoneNumberId = String(req.body.phoneNumberId || "").trim();
  if (phoneNumberId && !/^\d{5,20}$/.test(phoneNumberId)) {
    return res.status(400).json({ error: "O ID do número só tem algarismos" });
  }

  try {
    const all = await allSettings();
    const client = all.find((r) => r.company_id === req.params.id && r.company_id.startsWith("c_"));
    if (!client) return res.status(404).json({ error: "Cliente não encontrado" });
    if (phoneNumberId && all.some((r) => r !== client && r.data?.phoneNumberId === phoneNumberId)) {
      return res.status(409).json({ error: "Esse número já está noutro cliente" });
    }

    await saveSettings({ ...client.data, phoneNumberId }, client.company_id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/agenda", async (req, res) => {
  const date = String(req.query.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "Data inválida" });

  try {
    const slots = slotsFor(await getBusiness(), date, await companyAppointments(), String(req.query.prof || ""));

    // Um atendente vê que a hora está ocupada, mas só o nome dos seus clientes.
    if (req.user.role !== "admin") {
      const phones = await ownPhones(req.user.email);
      for (const slot of slots) {
        if (slot.marcacao && !phones.has(slot.marcacao.phone)) {
          slot.marcacao = { customer_name: "Ocupado", service: "outro atendente" };
        }
      }
    }
    res.json(slots);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/confirm-appointment", requireLead, async (req, res) => {
  try {
    const {
      customer_name,
      phone,
      service,
      appointment_date,
      price
    } = req.body;

    const { data: existing, error: checkError } = await tudo(supabase
      .from("appointments")
      .select("*")
      .eq("company_id", companyId())
      .eq("confirmed", true).order("created_at", { ascending: true }));

    if (checkError) {
      return res.status(500).json({
        error: checkError.message
      });
    }

    const business = await getBusiness();
    const duration = Number(req.body.duration) || business.horario.duracao;
    const professional = profissional(business, req.body.professional);
    if (business.profissionais?.length && !professional) return res.status(400).json({ error: "Escolhe o profissional" });
    const problema = problemaNaMarcacao(business, appointment_date, duration, existing || [], professional);
    if (problema) return res.status(400).json({ error: problema });

    const { error } = await supabase
      .from("appointments")
      .insert({
        company_id: companyId(),
        customer_name,
        phone,
        service,
        appointment_date,
        price: Number(String(price || 0).replace(",", ".")) || 0,
        duration,
        professional: professional || null,
        confirmed: true
      });

    if (error) {
      return res.status(500).json({
        error: error.message
      });
    }

    await supabase
      .from("conversations")
      .update({
        status: "Fechado",
        customer_name,
        unread_count: 0,
        last_activity: new Date().toISOString()
      })
      .eq("company_id", companyId())
      .eq("phone", phone);

    const quando = String(appointment_date).replace(/^\d{4}-(\d{2})-(\d{2}) /, "$2/$1 às ");
    const confirmationMessage = `Marcação confirmada 😊\n\nServiço: ${service}\nDia e hora: ${quando}\n\nEsperamos por ti!`;

    let warning;
    try {
      await sendWhatsAppMessage(phone, confirmationMessage);
      await saveMessage(phone, "assistant", confirmationMessage);
    } catch (sendError) {
      console.error("ERRO CONFIRMAÇÃO:", sendError.response?.data || sendError.message);
      warning = "Marcação guardada, mas a mensagem não foi enviada ao cliente";
    }

    await logAgentActivity({
      action: "appointment_confirmed",
      phone,
      metadata: {
        customer_name,
        service,
        appointment_date,
        price
      }
    });

    emitRealtime("appointment_confirmed", {
      phone,
      customer_name,
      service,
      appointment_date,
      price
    });

    res.json({
      success: true,
      warning
    });
  } catch (error) {
    console.error("ERRO CONFIRMAR:", error.response?.data || error.message);

    res.status(500).json({
      error: error.message
    });
  }
});

// Almoço ou sair mais cedo: ocupa a agenda como uma marcação, sem cliente nem mensagem.
app.post("/api/block", requireAdmin, async (req, res) => {
  try {
    const { date, de, ate } = req.body;
    const minutos = (h) => Number(String(h).slice(0, 2)) * 60 + Number(String(h).slice(3));
    const duration = minutos(ate) - minutos(de);
    if (!(duration >= 5)) return res.status(400).json({ error: "A hora de fim tem de ser depois da de início" });

    const business = await getBusiness();
    const professional = profissional(business, req.body.professional);
    const problema = problemaNaMarcacao(business, `${date} ${de}`, duration, await companyAppointments(), professional);
    if (problema) return res.status(400).json({ error: problema.replace(" Escolhe outra hora.", "") });

    const { error } = await supabase.from("appointments").insert({
      company_id: companyId(), customer_name: "Indisponível", phone: "bloqueio", service: "Não atendo",
      appointment_date: `${date} ${de}`, price: 0, duration, professional: professional || null, confirmed: true
    });
    if (error) return res.status(500).json({ error: error.message });

    emitRealtime("appointment_confirmed", { phone: "bloqueio" });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Cliente que ligou ou apareceu: entra na agenda sem WhatsApp nem mensagem.
app.post("/api/appointments", requireAdmin, async (req, res) => {
  try {
    const nome = String(req.body.customer_name || "").trim().slice(0, 100);
    const service = String(req.body.service || "").trim().slice(0, 100);
    const quando = String(req.body.appointment_date || "");
    const telefone = String(req.body.phone || "").replace(/\D/g, "").slice(0, 15);
    const duration = Number(req.body.duration);
    if (!nome || !service || !/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(quando) || !(duration >= 5 && duration <= 720)) {
      return res.status(400).json({ error: "Preenche o nome, o serviço, a hora e a duração" });
    }
    const business = await getBusiness();
    const professional = profissional(business, req.body.professional);
    if (business.profissionais?.length && !professional) return res.status(400).json({ error: "Escolhe o profissional" });
    const problema = problemaNaMarcacao(business, quando, duration, await companyAppointments(), professional);
    if (problema) return res.status(400).json({ error: problema });

    const { error } = await supabase.from("appointments").insert({
      company_id: companyId(), customer_name: nome, phone: telefone.length >= 9 ? telefone : "manual", service, appointment_date: quando,
      price: Number(String(req.body.price || 0).replace(",", ".")) || 0, duration, professional: professional || null, confirmed: true
    });
    if (error) return res.status(500).json({ error: error.message });

    emitRealtime("appointment_confirmed", { phone: "manual" });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Mudar dia, hora, duração, serviço ou valor; ou "cancelar" (não veio/desmarcou): fica guardada mas deixa de contar.
app.put("/api/appointments/:id", async (req, res) => {
  try {
    const todas = await companyAppointments();
    const atual = todas.find((a) => a.confirmed && String(a.id) === req.params.id);
    if (!atual) return res.status(404).json({ error: "Marcação não encontrada" });
    if (req.user.role !== "admin" && !(await ownPhones(req.user.email)).has(atual.phone)) {
      return res.status(403).json({ error: "Este lead não é teu" });
    }

    let patch = { confirmed: false };
    if (req.body.cancelar !== true) {
      const business = await getBusiness();
      const duration = Number(req.body.duration) || atual.duration || business.horario.duracao;
      if (!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(req.body.appointment_date) || !(duration >= 5 && duration <= 720)) {
        return res.status(400).json({ error: "Escolhe o dia, a hora e a duração" });
      }
      // Fora do horário ou por cima de outra: avisa (409) e só guarda se a pessoa confirmar.
      const professional = profissional(business, req.body.professional) || atual.professional || "";
      const problema = problemaNaMarcacao(business, req.body.appointment_date, duration, todas.filter((a) => a !== atual), professional);
      if (problema && req.body.forcar !== true) return res.status(409).json({ error: problema.replace(" Escolhe outra hora.", "") });
      patch = {
        appointment_date: req.body.appointment_date,
        duration,
        professional: professional || null,
        service: String(req.body.service || "").trim().slice(0, 100) || atual.service,
        price: Number(String(req.body.price || 0).replace(",", ".")) || 0
      };
    }

    const { error } = await supabase.from("appointments").update(patch).eq("company_id", companyId()).eq("id", atual.id);
    if (error) return res.status(500).json({ error: error.message });

    emitRealtime("appointment_confirmed", { phone: atual.phone });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/appointments", async (req, res) => {
  try {
    const { data, error } = await tudo(supabase
      .from("appointments")
      .select("*")
      .eq("company_id", companyId())
      .eq("confirmed", true)
      .order("created_at", { ascending: false }));

    if (error) {
      return res.status(500).json({
        error: error.message
      });
    }

    if (req.user.role === "admin") return res.json(data || []);

    const phones = await ownPhones(req.user.email);
    res.json((data || []).filter((item) => phones.has(item.phone)));
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

app.post("/api/send-message", requireLead, async (req, res) => {
  try {
    const { phone, message } = req.body;

    if (!phone || !message) {
      return res.status(400).json({
        error: "Telefone e mensagem são obrigatórios"
      });
    }

    if (!(await janelaAberta(phone))) return res.status(409).json({ error: JANELA_FECHADA });

    await sendWhatsAppMessage(phone, message);
    await saveMessage(phone, "assistant", message);

    await logAgentActivity({
      action: "manual_message_sent",
      phone,
      metadata: {
        message
      }
    });


    res.json({
      success: true
    });
  } catch (error) {
    console.error("ERRO ENVIAR MANUAL:", error.response?.data || error.message);

    res.status(500).json({
      error: error.message
    });
  }
});



const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 16 * 1024 * 1024, files: 1 }
});

app.post(
  "/api/send-media",
  upload.single("file"),
  inTenant,
  requireLead,
  async (req, res) => {
    try {
      const { phone } = req.body;
      const file = req.file;
      console.log("UPLOAD RECEBIDO:", {
  originalname: file?.originalname,
  mimetype: file?.mimetype,
  path: file?.path
});

      if (!phone || !file) {
        return res.status(400).json({
          error: "Telefone e arquivo obrigatórios"
        });
      }

      if (!(await janelaAberta(phone))) return res.status(409).json({ error: JANELA_FECHADA });

let finalPath = file.path;
let finalMime = file.mimetype;
let finalName = file.originalname;

const formato = file.mimetype === "application/octet-stream" ? "webm" : formatoGravado(file.mimetype, file.originalname);

if (formato) {
  const outputPath = `${file.path}.mp3`;

  await paraMp3(file.path, outputPath, formato);

  finalPath = outputPath;
  finalMime = "audio/mpeg";
  finalName = "audio.mp3";
  console.log("ÁUDIO CONVERTIDO:", file.size, "->", fs.statSync(outputPath).size, "bytes");

}

      // Em simulação nada vai para a Meta: só fica registado na conversa.
      let type = "document", mediaId = "simulado";
      if (process.env.SIMULATE !== "1") {
      const formData = new FormData();

      formData.append(
        "messaging_product",
        "whatsapp"
      );

      formData.append(
        "file",
        fs.createReadStream(finalPath),
        {
          filename: finalName,
          contentType: finalMime
        }
      );

      const uploadResponse =
        await axios.post(
          `https://graph.facebook.com/v20.0/${await whatsappNumber()}/media`,
          formData,
          {
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
              ...formData.getHeaders()
            }
          }
        );

      mediaId =
        uploadResponse.data.id;


if (file.mimetype.startsWith("image/")) {
  type = "image";
}

if (file.mimetype.startsWith("video/")) {
  type = "video";
}

if (finalMime.startsWith("audio/")) {
  type = "audio";
}



      await axios.post(
        `https://graph.facebook.com/v20.0/${await whatsappNumber()}/messages`,
        {
          messaging_product:
            "whatsapp",
          to: phone,
          type,
          [type]: type === "document"
  ? {
      id: mediaId,
      filename: finalName
    }
  : {
      id: mediaId
    }
        },
        {
          headers: {
            Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
            "Content-Type":
              "application/json"
          }
        }
      );

      }

     await saveMessage(
  phone,
  "assistant",
  `Arquivo enviado: ${finalName}`,
  {
    type,
    media_url: mediaId,
    media_mime_type:
      finalMime,
    media_filename:
      finalName
  }
);

      res.json({
        success: true
      });
    } catch (error) {
      console.error(
        "SEND MEDIA ERROR:",
        error.response?.data ||
          error.message
      );

      res.status(500).json({
        error:
          error.response?.data
            ?.error?.message ||
          "Erro ao enviar mídia"
      });
    } finally {
      // Os ficheiros dos clientes não ficam no servidor, mesmo quando o envio falha.
      for (const path of [req.file?.path, req.file && `${req.file.path}.mp3`]) {
        if (path) fs.rmSync(path, { force: true });
      }
    }
  }
);

app.post("/api/follow-up", requireLead, async (req, res) => {
  try {
    const { phone } = req.body;

    const message =
      "Olá 😊 Queria só saber se ainda posso ajudar com a tua marcação.";

    if (!(await janelaAberta(phone))) return res.status(409).json({ error: JANELA_FECHADA });

    await sendWhatsAppMessage(phone, message);
    await saveMessage(phone, "assistant", message);

    await logAgentActivity({
      action: "follow_up_sent",
      phone,
      metadata: {
        message
      }
    });

    res.json({
      success: true
    });
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

// Só na demonstração local: conversar como se fosse o cliente.
if (process.env.SIMULATE === "1") {
  const PHONE = "351000000000";
  const known = (id) => (String(id).startsWith("demo_") && businesses[id] ? id : "demo_piercing");

  app.get("/simulador", (req, res) => res.sendFile("demo/simulador.html", { root: process.cwd() }));

  app.get("/simulador/historico", (req, res) =>
    tenant.run(known(req.query.company), async () => res.json(await getHistory(PHONE))));

  app.post("/simulador/mensagem", async (req, res) => {
    const text = String(req.body.text || "").slice(0, 500);

    await tenant.run(known(req.body.company), () => handleIncoming({
      messages: [{ id: crypto.randomUUID(), from: PHONE, type: "text", text: { body: text } }],
      contacts: [{ profile: { name: "Cliente de teste" } }]
    }));
    res.json({ ok: true });
  });

  app.post("/simulador/ficheiro", upload.single("file"), async (req, res) => {
    const { file } = req;
    const type = file?.mimetype.startsWith("image/") ? "image" : file?.mimetype.startsWith("audio/") ? "audio" : null;
    if (!type || file.size > 3 * 1024 * 1024) return res.status(400).json({ error: "Envia um áudio ou uma foto até 3 MB" });

    const id = `sim${Date.now()}`;
    simMedia.set(id, { buffer: await fs.promises.readFile(file.path), mime: file.mimetype });
    await fs.promises.unlink(file.path);

    await tenant.run(known(req.body.company), () => handleIncoming({
      messages: [{ id: crypto.randomUUID(), from: PHONE, type, [type]: { id, mime_type: file.mimetype } }],
      contacts: [{ profile: { name: "Cliente de teste" } }]
    }));
    res.json({ ok: true });
  });
}

// Erros de envio (ficheiro grande, pedido mal formado) sem detalhes internos.
app.use((error, req, res, next) => {
  console.error("ERRO PEDIDO:", error.message);
  const big = error.code === "LIMIT_FILE_SIZE" || error.type === "entity.too.large";
  res.status(big ? 413 : error.status || 500).json({ error: big ? "Ficheiro demasiado grande (máximo 16 MB)" : "Pedido inválido" });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, process.env.SIMULATE === "1" ? "127.0.0.1" : undefined, () => {
  console.log(`Luna AI Enterprise rodando na porta ${PORT}`);
});
