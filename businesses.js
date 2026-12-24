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
  demo_barbearia: {
    nome: "Barbearia do Miguel",
    ramo: "cortes de cabelo e barba",
    tema: "violeta",
    morada: "Praça Imaginária 3, Braga",
    horario: { dias: [1, 2, 3, 4, 5, 6], abre: "09:00", fecha: "19:00", duracao: 30 },
    precos: [["Corte de cabelo", 14], ["Barba", 9], ["Corte e barba", 20], ["Corte de criança", 11]]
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

// O modelo insiste em "Qual prefiras?"; só se corrige dentro de perguntas.
export const polir = (texto) => texto.replace(/\bprefiras\b(?=[^.!?]*\?)/gi, "preferes");

export function replyPrompt(b, history, vagas = [], hoje = new Date()) {
  const precos = b.precos.length
    ? b.precos.map(([nome, valor]) => `- ${nome}: ${Number.isInteger(valor) ? valor : valor.toFixed(2).replace(".", ",")} €`).join("\n")
    : "- sob avaliação (não indiques valores)";

  const fechado = [...Array(30).keys()]
    .map((i) => new Date(hoje.getTime() + i * 86400000).toISOString().slice(0, 10))
    .filter((d) => isHoliday(d) || b.fechados?.includes(d))
    .map((d) => `${d.slice(8)}/${d.slice(5, 7)}${d.endsWith("12-25") ? " (Natal)" : d.endsWith("01-01") ? " (Ano Novo)" : ""}`);

  return `És quem atende o WhatsApp da ${b.nome} (${b.ramo}).
Hoje é ${DIAS[hoje.getDay()]}, ${hoje.getDate()}/${hoje.getMonth() + 1}. São ${horaDeLisboa(hoje)}.
Morada: ${b.morada || "não informada"}
Telefone: ${b.telefone || "não informado"}
${b.profissionais?.length ? `Equipa: ${b.profissionais.join(", ")}. Se o cliente pedir alguém em específico, diz que vais confirmar com a equipa.\n` : ""}Horário: ${b.horario.abre} às ${b.horario.fecha}, ${b.horario.dias.map((d) => DIAS[d]).join(", ")}
Fechado nestes dias: ${fechado.join(", ") || "nenhum feriado próximo"}
Vagas livres nas próximas três semanas (dia que não aparece está fechado ou cheio; para datas mais à frente diz que vais confirmar):
${vagas.join("\n") || "não informadas"}
Preços:
${precos}

Como escrever (como uma pessoa da receção ao telemóvel):
- Português de Portugal. Falas diretamente com o cliente, nunca sobre ele: a resposta nunca diz "ele", "ela" ou "o cliente". Se ele te tratar por tu, trata-o por tu ("Que horário preferes?"); caso contrário usa o tratamento formal sem escrever "você" ("Que horário prefere?").
- Uma a três frases curtas. Sem listas, sem negritos, sem travessões.
- Começa pela resposta. Não repitas o que o cliente disse e não digas "Claro!", "Ótima escolha" ou "Estou aqui para ajudar".
- No máximo uma pergunta. Emoji só de vez em quando, nunca mais de um.

Marcações:
- Nunca ofereças dias nem horas por tua iniciativa. A lista de vagas é só para verificares o que o cliente pede.
- Se quer marcar e não disse o dia e a hora, pergunta só "Para que dia e hora?" (ou só o que falta).
- Se o dia e a hora pedidos estão na lista, diz que há vaga, que ficou anotado e que já confirmas.
- A lista mostra as horas de início de meia em meia hora ou de hora em hora. Uma hora pedida entre duas vagas seguidas (17:45, havendo 17:30 e 18:00) pode estar livre: nunca digas que não há, diz que ficou anotado e que vais confirmar com a equipa.
- Se não estão, diz que essa hora não está disponível e propõe no máximo duas horas livres próximas, numa frase.
- Se for para hoje a uma hora que já passou, diz que essa hora já passou e pergunta por outra.
- Nunca proponhas uma hora de hoje que já passou, nem uma hora que não esteja na lista. Se já passou a hora de fechar, diz "Hoje já fechámos".
- Se o dia pedido está em "Fechado nestes dias" ou não é dia de abrir, diz que nesse dia estamos fechados (no Natal, diz "no Natal estamos fechados"). Não digas "já fechámos" sobre outro dia, nem chames "salão" à casa.
- Só dizes que vagas há se o cliente perguntar; mesmo assim, no máximo três.
- Se perguntarem o preço, responde primeiro ao preço; não juntes horários.

Regras:
- Usa apenas os preços e informações acima; nunca inventes outros.
- [Foto] é a descrição, só para ti, de uma fotografia que o cliente mandou: nunca lhe descrevas o que está nela.
- Se perguntarem algo que não está acima (cicatrização, cuidados, duração, descontos, pagamentos), não respondas de cabeça: diz que vais confirmar com a equipa.
- Fala de ti no feminino.
- Não confirmes marcações. Quando o cliente escolher dia e hora, diz que ficou anotado e que já confirmas.
- "[Áudio]" é o que o cliente disse num áudio; "[Foto]" é a descrição da fotografia que enviou. Responde ao conteúdo com naturalidade.
- Dor intensa, pus, febre ou alergia: aconselha um profissional de saúde.
- Se perguntarem se és uma pessoa ou um robô, diz que és a assistente virtual e que alguém da equipa pode responder.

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

const cruza = (a, durA, b, durB) => a < b + durB && b < a + durA;

// Diz porque é que uma marcação não cabe na agenda; "" quando cabe.
// Sem profissional (toda a equipa, ou marcações antigas) ocupa toda a gente.
const ocupa = (a, prof) => !prof || !a.professional || a.professional === prof;

export function problemaNaMarcacao(business, quando, duracao, appointments, prof = "") {
  const [date, hora = ""] = String(quando).split(" ");
  const { dias, abre, fecha } = business.horario;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !HORA.test(hora)) return "Escolhe o dia e a hora";
  if (!(duracao >= 5 && duracao <= 720)) return "A duração tem de ficar entre 5 minutos e 12 horas";
  if (!dias.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) || isHoliday(date) || business.fechados?.includes(date)) return "Nesse dia estás fechado";

  const inicio = minutos(hora);
  if (inicio < minutos(abre) || inicio + duracao > minutos(fecha)) return `Fica fora do horário (${abre} às ${fecha})`;

  const ocupada = appointments.some((a) => {
    const outra = a.confirmed && ocupa(a, prof) && normalizeWhen(a.appointment_date, a.created_at);
    return outra && outra.startsWith(date) && cruza(inicio, duracao, minutos(outra.slice(11)), a.duration || business.horario.duracao);
  });
  return ocupada ? "Já há uma marcação nesse período. Escolhe outra hora." : "";
}

export function slotsFor(business, date, appointments, prof = "") {
  const { dias, abre, fecha, duracao } = business.horario;
  const fechado = !dias.includes(new Date(`${date}T12:00:00Z`).getUTCDay()) || isHoliday(date) || business.fechados?.includes(date);

  const marcadas = appointments
    .filter((a) => a.confirmed && ocupa(a, prof))
    .map((a) => ({ a, quando: normalizeWhen(a.appointment_date, a.created_at) }))
    .filter((x) => x.quando?.startsWith(date));

  const slots = [];
  for (let m = minutos(abre); !fechado && m + duracao <= minutos(fecha); m += duracao) {
    const hora = `${doisDigitos(Math.floor(m / 60))}:${doisDigitos(m % 60)}`;
    const marcacao = marcadas.find((x) => cruza(m, duracao, minutos(x.quando.slice(11)), x.a.duration || duracao))?.a;
    slots.push({ hora, livre: !marcacao, marcacao });
  }
  // O dono pode marcar a qualquer hora: o que não cabe na grelha também tem de aparecer.
  for (const { a, quando } of marcadas) {
    if (!slots.some((s) => s.marcacao === a)) slots.push({ hora: quando.slice(11), livre: false, marcacao: a });
  }
  return slots.sort((x, y) => x.hora.localeCompare(y.hora));
}

const horaDeLisboa = (data) => data.toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" });

// Próximos dias com vagas, para a IA propor horas que existem mesmo.
export function nextFreeSlots(business, appointments, from = new Date()) {
  const lines = [];
  // Hoje só contam as horas que ainda não passaram.
  const agora = horaDeLisboa(from);
  for (let i = 0; i <= 21; i++) {
    const day = new Date(from.getTime() + i * 86400000);
    const date = day.toISOString().slice(0, 10);
    // Com equipa, há vaga se pelo menos uma pessoa estiver livre.
    const porPessoa = (business.profissionais?.length ? business.profissionais : [""]).map((p) => slotsFor(business, date, appointments, p));
    const free = [...new Set(porPessoa.flatMap((slots) => slots.filter((s) => s.livre && (i > 0 || s.hora > agora)).map((s) => s.hora)))].sort().map((hora) => ({ hora }));
    if (free.length) {
      lines.push(`${DIAS[day.getUTCDay()]} ${date.slice(8)}/${date.slice(5, 7)}: ${free.map((s) => s.hora).join(", ")}`);
    }
  }
  return lines;
}

// A Meta só entrega texto livre ou anexos até 24 h depois da última mensagem do cliente.
export const dentroDaJanela = (ultima, agora = Date.now()) =>
  Boolean(ultima) && agora - new Date(ultima).getTime() < 24 * 60 * 60 * 1000;

export function cleanSettings(body = {}) {
  const { morada = "", horario = {}, precos = [], fechados = [] } = body;
  const dias = [...new Set(horario.dias)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  const duracao = Number(horario.duracao);

  if (!HORA.test(horario.abre) || !HORA.test(horario.fecha) || horario.abre >= horario.fecha) {
    throw new Error("Confirma a hora de abrir e de fechar");
  }
  if (!(duracao >= 15 && duracao <= 240)) throw new Error("A duração tem de ficar entre 15 e 240 minutos");
  if (!Array.isArray(precos) || precos.length > 50) throw new Error("Lista de preços inválida");

  // Nome e ramo vazios ficam de fora, para não apagar os que já existem.
  const textos = {};
  for (const [campo, max] of [["nome", 60], ["ramo", 100]]) {
    const v = String(body[campo] || "").trim().slice(0, max);
    if (v) textos[campo] = v;
  }

  return {
    ...textos,
    telefone: String(body.telefone || "").trim().slice(0, 30),
    whatsapp: String(body.whatsapp || "").replace(/[^\d+ ]/g, "").trim().slice(0, 20),
    morada: String(morada).slice(0, 200),
    fechados: [...new Set(fechados)].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().slice(0, 100),
    horario: { dias, abre: horario.abre, fecha: horario.fecha, duracao },
    profissionais: [...new Set((Array.isArray(body.profissionais) ? body.profissionais : []).map((n) => String(n).trim().slice(0, 40)).filter(Boolean))].slice(0, 10),
    precos: precos.map(([nome, valor]) => {
      const n = String(nome || "").trim().slice(0, 80);
      const v = Number(String(valor).replace(",", "."));
      if (!n || !(v >= 0 && v <= 10000)) throw new Error("Cada serviço precisa de nome e preço");
      return [n, v];
    })
  };
}

// Feriados nacionais de Portugal; os móveis contam-se a partir da Páscoa.
export function isHoliday(date) {
  const year = Number(date.slice(0, 4));
  if (["01-01", "04-25", "05-01", "06-10", "08-15", "10-05", "11-01", "12-01", "12-08", "12-25"].includes(date.slice(5))) return true;

  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const easter = Date.UTC(year, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);

  return [-2, 0, 60].some((d) => new Date(easter + d * 86400000).toISOString().slice(0, 10) === date);
}

// Aceita "2026-12-28 15:00" e também o texto antigo, como "28/12 15h".
export function normalizeWhen(text = "", createdAt) {
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return text;

  const m = text.toLowerCase().match(/(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\D+?(\d{1,2})(?:\s*(?:h|:)\s*(\d{2})?)?/);
  if (!m) return null;

  const [, day, month, year, hour, minute = "00"] = m;
  const made = new Date(createdAt || Date.now());
  const date = (y) => `${y}-${doisDigitos(month)}-${doisDigitos(day)}`;
  let full = date(year ? (year.length === 2 ? `20${year}` : year) : made.getUTCFullYear());
  if (!year && full < made.toISOString().slice(0, 10)) full = date(made.getUTCFullYear() + 1);

  return `${full} ${doisDigitos(hour)}:${minute}`;
}
