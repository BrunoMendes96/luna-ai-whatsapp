const acharData = (message) =>
    message.match(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/) ||
    message.match(/\bdia\s+\d{1,2}\b/) ||
    message.match(/(?<![a-zà-ú])(?:hoje|amanh[ãa]|(?:segunda|ter[çc]a|quarta|quinta|sexta)(?:-feira)?|s[áa]bado|domingo)(?![a-zà-ú])/);

// (?<![a-zà-ú]) impede que "mas 2" ou "duas 3" contem como hora.
const acharHora = (message, contexto = message) =>
    message.match(/\b\d{1,2}h(?:\d{2})?(?![a-zà-ú])/) ||
    message.match(/\b\d{1,2}:\d{2}\b/) ||
    message.match(/\b\d{1,2}\s*horas\b/) ||
    message.match(/\b\d{1,2}(?=\s*(?:hora )?da (?:tarde|manhã|noite))/) ||
    message.match(/(?<![a-zà-ú])às\s+\d{1,2}\b/) ||
    (/(agend|marcar|marca[çc][aã]o|hor[aá]rio)/.test(contexto) &&
      message.match(/(?<![a-zà-ú])as\s+\d{1,2}\b/));

const DIAS_SEMANA = [/^domingo/, /^segunda/, /^ter/, /^quarta/, /^quinta/, /^sexta/, /^s[áa]bado/];
const dois = (n) => String(n).padStart(2, "0");

// "amanhã" conta a partir do dia em que o cliente escreveu, na hora de Portugal.
function paraData(achado, texto, quando) {
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Lisbon" }).format(new Date(quando || Date.now()));
  const base = new Date(`${hoje}T12:00:00Z`);
  const daqui = (dias) => new Date(base.getTime() + dias * 86400000).toISOString().slice(0, 10);

  if (achado === "hoje") return hoje;
  if (/^amanh/.test(achado)) return daqui(/depois de amanh/.test(texto) ? 2 : 1);

  const semana = DIAS_SEMANA.findIndex((d) => d.test(achado));
  if (semana >= 0) return daqui((semana - base.getUTCDay() + 7) % 7);

  const [dia, mes, ano] = achado.replace(/^dia\s+/, "").split(/[\/-]/).map(Number);
  let y = ano ? (ano < 100 ? 2000 + ano : ano) : base.getUTCFullYear();
  let m = mes || base.getUTCMonth() + 1;
  const montar = () => `${y}-${dois(m)}-${dois(dia)}`;
  if (!ano && montar() < hoje) {
    if (mes) y += 1;
    else if (++m > 12) { m = 1; y += 1; }
  }
  const data = new Date(`${montar()}T12:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === montar() ? montar() : "";
}

const NUMEROS = ["uma", "duas", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze"];

// Os áudios chegam com a hora por extenso: "às três horas" passa a "às 3 horas".
const porAlgarismos = (texto) => texto.replace(
  new RegExp(`(?<=(?<![a-zà-ú])às\\s+)(${NUMEROS.join("|")})(?![a-zà-ú])|(?<![a-zà-ú])(${NUMEROS.join("|")})(?=\\s+(?:horas|da (?:manhã|tarde)))`, "g"),
  (n) => NUMEROS.indexOf(n) + 1
);

// "Sim" a "Preferes 15h?" vale como o cliente ter dito a hora.
function horaAceite(texto, anterior) {
  if (!/^\s*(sim|pode ser|ok|está bem|isso|combinado|perfeito|claro)(?![a-zà-ú])/.test(texto) || anterior?.role !== "assistant") return "";
  const pergunta = String(anterior.content || "").toLowerCase().match(/[^.!?]*\?/g)?.pop() || "";
  return (pergunta.match(/\d{1,2}(?:h|:\d{2})/g) || []).length === 1 ? ` ${pergunta}` : "";
}

function paraHora(achado, texto) {
  const [, h, min = "00"] = achado.match(/(\d{1,2})(?:\s*[h:]\s*(\d{2}))?/);
  const tarde = /da (tarde|noite)/.test(texto) || (!h.startsWith("0") && Number(h) >= 1 && Number(h) < 8 && !/da manhã/.test(texto));
  const hora = Number(h) < 12 && tarde ? Number(h) + 12 : Number(h);
  return hora < 24 && Number(min) < 60 ? `${dois(hora)}:${min}` : "";
}

const ZONAS = { nariz: "no nariz", septo: "no septo", "língua": "na língua", orelha: "na orelha", "lábio": "no lábio", umbigo: "no umbigo", sobrancelha: "na sobrancelha", mamilo: "no mamilo" };

function acharServico(message) {
  let service = "";
  if (/piercing|(?<![a-zà-ú])fur(?:ar|o)(?![a-zà-ú])/.test(message)) service = "Piercing";
  if (message.includes("tattoo") || message.includes("tatuagem")) service = "Tattoo";
  if (message.includes("estética") || message.includes("estetica")) service = "Estética";
  if (/unhas?|verniz|manicure/.test(message)) service = "Unhas";
  if (!service && message.includes("sobrancelha")) service = "Sobrancelhas";
  if (message.includes("pestana")) service = "Pestanas";
  return service;
}

// Junta o dia e a hora ditos em mensagens diferentes, desde a última marcação confirmada.
export function pedidoDeMarcacao(history) {
  const desde = history.findLastIndex((m) => m.role === "assistant" && m.content?.startsWith("Marcação confirmada"));
  const recentes = history.slice(desde + 1);
  const falas = recentes.flatMap((m, i) => {
    if (m.role !== "user") return [];
    const texto = porAlgarismos(String(m.content || "").toLowerCase());
    return [{ texto: texto + horaAceite(texto, recentes[i - 1]), quando: m.created_at }];
  }).slice(-4);
  const contexto = falas.map((f) => f.texto).join(" ");
  const pedido = { data: "", hora: "", novo: false };

  for (const [i, { texto, quando }] of [...falas].reverse().entries()) {
    const data = acharData(texto);
    const hora = acharHora(texto, contexto);
    if (i === 0) pedido.novo = Boolean(data || hora);
    if (data && !pedido.data) pedido.data = paraData(data[0], texto, quando);
    if (hora && !pedido.hora) pedido.hora = paraHora(hora[0], texto);
  }

  // A parte do corpo mais recente, para a marcação dizer "Piercing no nariz" e não só "Piercing".
  const zona = [...contexto.matchAll(new RegExp(`(?<![a-zà-ú])(${Object.keys(ZONAS).join("|")})`, "g"))].pop();
  if (zona) pedido.zona = ZONAS[zona[1]];
  const servico = acharServico(contexto);
  if (servico) pedido.servico = servico;

  return pedido;
}

export function detectAppointment(text) {
  const message = text.toLowerCase();
  const dateMatch = acharData(message);
  const hourMatch = acharHora(message);

  if (!dateMatch || !hourMatch) return null;

  const service = acharServico(message) || "Serviço não informado";

  return {
    service,
    appointment_date: `${dateMatch[0]} ${hourMatch[0]}`
  };
}
