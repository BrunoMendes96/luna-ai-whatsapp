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
    horario: "terça a sábado, 11h às 19h",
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
    horario: "segunda a sábado, 9h30 às 19h30",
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

export function replyPrompt(id, history) {
  const b = businessFor(id);
  const precos = b.precos.length
    ? b.precos.map(([nome, valor]) => `- ${nome}: ${valor} €`).join("\n")
    : "- sob avaliação (não indiques valores)";

  return `És a atendente de WhatsApp da ${b.nome} (${b.ramo}).
Morada: ${b.morada || "não informada"}
Horário: ${b.horario || "não informado"}
Preços:
${precos}

Regras:
- Responde curto e natural, em português de Portugal.
- No máximo uma pergunta por resposta.
- Usa apenas os preços e informações acima; nunca inventes outros.
- Não confirmes agendamentos: diz que vais verificar a disponibilidade.
- Dor intensa, pus, febre ou alergia: aconselha um profissional de saúde.

Conversa até agora (a última mensagem é a do cliente):
${history.map((m) => `${m.role === "user" ? "Cliente" : "Atendente"}: ${m.content}`).join("\n")}`;
}
