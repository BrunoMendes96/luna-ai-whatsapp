// Cópia de segurança de todas as tabelas para ../Copias-Luna/<data>. Uso: npm run copia
import fs from "fs";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

dotenv.config();
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
const pasta = `../Copias-Luna/${new Date().toLocaleDateString("sv-SE")}`;
fs.mkdirSync(pasta, { recursive: true });

for (const tabela of ["companies", "company_settings", "crm_agents", "conversations", "appointments", "crm_agent_activity", "crm_automations", "users_crm"]) {
  const linhas = [];
  for (let inicio = 0; ; inicio += 1000) {
    const { data, error } = await supabase.from(tabela).select("*").range(inicio, inicio + 999);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    linhas.push(...data);
    if (data.length < 1000) break;
  }
  // Senhas e chaves nunca vão para a cópia.
  const limpas = linhas.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !/pass|senha|token|secret/i.test(k))));
  fs.writeFileSync(`${pasta}/${tabela}.json`, JSON.stringify(limpas, null, 2));
  console.log(tabela, limpas.length);
}
console.log("Cópia guardada em", pasta);
