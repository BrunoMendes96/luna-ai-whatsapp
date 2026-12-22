// Dados de cada empresa, pela coluna company_id da base de dados.
export const businesses = {
  default_company: {
    nome: "Luna Studio",
    ramo: "body piercing, fine tattoo e estética",
    tema: "violeta",
    precos: []
  },
  demo_piercing: {
    nome: "Agulha & Aço",
    ramo: "body piercing",
    tema: "cobre",
    morada: "Rua Fictícia 12, Lisboa",
    horario: { dias: [2, 3, 4, 5, 6], abre: "11:00", fecha: "19:00", duracao: 30 },
    precos: [
      ["Furo no lóbulo (com joia de titânio)", 25],
      ["Piercing no nariz", 35],
      ["Helix ou tragus", 40],
      ["Umbigo", 45],
      ["Troca de joia", 8]
    ]
  },
  demo_estetica: {
    nome: "Pétala Estética",
    ramo: "unhas, sobrancelhas e pestanas",
    tema: "rosa",
    morada: "Avenida Inventada 7, Porto",
    horario: { dias: [1, 2, 3, 4, 5, 6], abre: "09:30", fecha: "19:30", duracao: 60 },
    precos: [
      ["Verniz gel", 18],
      ["Unhas de gel com extensão", 35],
      ["Design de sobrancelhas", 10],
      ["Brow lamination", 30],
      ["Extensão de pestanas clássica", 45],
      ["Lifting de pestanas", 30]
    ]
  }
};

export const businessFor = (id) => businesses[id] || businesses.default_company;

export function replyPrompt(b, history, vagas = []) {
  const precos = b.precos.length
    ? b.precos.map(([nome, valor]) => `- ${nome}: ${valor} €`).join("\n")
    : "- sob avaliação (não indiques valores)";

  return `És a atendente de WhatsApp da ${b.nome} (${b.ramo}).
Morada: ${b.morada || "não informada"}
Horário: ${b.horario.abre} às ${b.horario.fecha}, ${b.horario.dias.map((d) => DIAS[d]).join(", ")}
Vagas livres:
${vagas.join("\n") || "não informadas"}
Preços:
${precos}

Regras:
- Responde curto e natural, em português de Portugal.
- No máximo uma pergunta por resposta.
- Usa apenas os preços e informações acima; nunca inventes outros.
- Podes propor só as vagas livres acima. Não confirmes marcações: a equipa confirma depois.
- Dor intensa, pus, febre ou alergia: aconselha um profissional de saúde.

Conversa até agora (a última mensagem é a do cliente):
${history.map((m) => `${m.role === "user" ? "Cliente" : "Atendente"}: ${m.content}`).join("\n")}`;
}

const HORARIO = { dias: [1, 2, 3, 4, 5, 6], abre: "10:00", fecha: "19:00", duracao: 60 };
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
const doisDigitos = (n) => String(n).padStart(2, "0");

// O que o admin guardou no painel sobrepõe-se aos valores de origem.
export const mergeSettings = (id, saved) => ({ horario: HORARIO, morada: "", ...businessFor(id), ...saved });

export function slotsFor(business, date, appointments) {
  const { dias, abre, fecha, duracao } = business.horario;
  if (!dias.includes(new Date(`${date}T12:00:00Z`).getUTCDay())) return [];

  const slots = [];
  for (let m = minutos(abre); m + duracao <= minutos(fecha); m += duracao) {
    const hora = `${doisDigitos(Math.floor(m / 60))}:${doisDigitos(m % 60)}`;
    const marcacao = appointments.find((a) => a.confirmed && a.appointment_date === `${date} ${hora}`);
    slots.push({ hora, livre: !marcacao, marcacao });
  }
  return slots;
}

// Próximos dias com vagas, para a IA propor horas que existem mesmo.
export function nextFreeSlots(business, appointments, from = new Date()) {
  const lines = [];
  for (let i = 1; i <= 14 && lines.length < 3; i++) {
    const day = new Date(from.getTime() + i * 86400000);
    const date = day.toISOString().slice(0, 10);
    const free = slotsFor(business, date, appointments).filter((s) => s.livre).slice(0, 6);
    if (free.length) {
      lines.push(`${DIAS[day.getUTCDay()]} ${date.slice(8)}/${date.slice(5, 7)}: ${free.map((s) => s.hora).join(", ")}`);
    }
  }
  return lines;
}

export function cleanSettings(body = {}) {
  const { morada = "", horario = {}, precos = [] } = body;
  const dias = [...new Set(horario.dias)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  const duracao = Number(horario.duracao);

  if (!HORA.test(horario.abre) || !HORA.test(horario.fecha) || horario.abre >= horario.fecha) {
    throw new Error("Confirma a hora de abrir e de fechar");
  }
  if (!(duracao >= 15 && duracao <= 240)) throw new Error("A duração tem de ficar entre 15 e 240 minutos");
  if (!Array.isArray(precos) || precos.length > 50) throw new Error("Lista de preços inválida");

  return {
    morada: String(morada).slice(0, 200),
    horario: { dias, abre: horario.abre, fecha: horario.fecha, duracao },
    precos: precos.map(([nome, valor]) => {
      const n = String(nome || "").trim().slice(0, 80);
      const v = Number(valor);
      if (!n || !(v >= 0 && v <= 10000)) throw new Error("Cada serviço precisa de nome e preço");
      return [n, v];
    })
  };
}
