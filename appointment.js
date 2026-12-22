export function detectAppointment(text) {
  const message = text.toLowerCase();

  const dateMatch =
    message.match(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/) ||
    message.match(/\bdia\s+\d{1,2}\b/) ||
    message.match(/(?<![a-zà-ú])(?:hoje|amanh[ãa]|(?:segunda|ter[çc]a|quarta|quinta|sexta)(?:-feira)?|s[áa]bado|domingo)(?![a-zà-ú])/);

  // (?<![a-zà-ú]) impede que "mas 2" ou "duas 3" contem como hora.
  const hourMatch =
    message.match(/\b\d{1,2}h(?:\d{2})?(?![a-zà-ú])/) ||
    message.match(/\b\d{1,2}:\d{2}\b/) ||
    message.match(/\b\d{1,2}\s*horas\b/) ||
    message.match(/(?<![a-zà-ú])às\s+\d{1,2}\b/) ||
    (/(agend|marcar|marca[çc][aã]o|hor[aá]rio)/.test(message) &&
      message.match(/(?<![a-zà-ú])as\s+\d{1,2}\b/));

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
