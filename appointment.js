const acharData = (message) =>
    message.match(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/) ||
    message.match(/\bdia\s+\d{1,2}\b/) ||
    message.match(/(?<![a-zà-ú])(?:hoje|amanh[ãa]|(?:segunda|ter[çc]a|quarta|quinta|sexta)(?:-feira)?|s[áa]bado|domingo)(?![a-zà-ú])/);

// (?<![a-zà-ú]) impede que "mas 2" ou "duas 3" contem como hora.
const acharHora = (message, contexto = message) =>
    message.match(/\b\d{1,2}h(?:\d{2})?(?![a-zà-ú])/) ||
    message.match(/\b\d{1,2}:\d{2}\b/) ||
    message.match(/\b\d{1,2}\s*horas\b/) ||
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

function paraHora(achado, texto) {
  const [, h, min = "00"] = achado.match(/(\d{1,2})(?:\s*[h:]\s*(\d{2}))?/);
  const hora = Number(h) < 12 && /da (tarde|noite)/.test(texto) ? Number(h) + 12 : Number(h);
  return hora < 24 && Number(min) < 60 ? `${dois(hora)}:${min}` : "";
}

// Junta o dia e a hora ditos em mensagens diferentes, desde a última marcação confirmada.
export function pedidoDeMarcacao(history) {
  const desde = history.findLastIndex((m) => m.role === "assistant" && m.content?.startsWith("Marcação confirmada"));
  const falas = history.slice(desde + 1).filter((m) => m.role === "user").slice(-4)
    .map((m) => ({ texto: String(m.content || "").toLowerCase(), quando: m.created_at }));
  const contexto = falas.map((f) => f.texto).join(" ");
  const pedido = { data: "", hora: "", novo: false };

  for (const [i, { texto, quando }] of [...falas].reverse().entries()) {
    const data = acharData(texto);
    const hora = acharHora(texto, contexto);
    if (i === 0) pedido.novo = Boolean(data || hora);
    if (data && !pedido.data) pedido.data = paraData(data[0], texto, quando);
    if (hora && !pedido.hora) pedido.hora = paraHora(hora[0], texto);
  }

  return pedido;
}

export function detectAppointment(text) {
  const message = text.toLowerCase();
  const dateMatch = acharData(message);
  const hourMatch = acharHora(message);

  if (!dateMatch || !hourMatch) return null;

  let service = "Serviço não informado";

  if (message.includes("piercing")) service = "Piercing";
  if (message.includes("tattoo") || message.includes("tatuagem")) service = "Tattoo";
  if (message.includes("estética") || message.includes("estetica")) service = "Estética";
  if (/unhas?|verniz|manicure/.test(message)) service = "Unhas";
  if (message.includes("sobrancelha")) service = "Sobrancelhas";
  if (message.includes("pestana")) service = "Pestanas";

  return {
    service,
    appointment_date: `${dateMatch[0]} ${hourMatch[0]}`
  };
}
