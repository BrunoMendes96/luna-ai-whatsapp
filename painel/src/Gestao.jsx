import { useCallback, useEffect, useRef, useState } from "react";

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const card = "entra bg-[var(--card)] border border-zinc-800 rounded-2xl p-4";
const field = "bg-[var(--bg)] border border-white/10 rounded-xl p-2.5 text-sm w-full";
const primary = "bg-purple-500 text-[rgb(var(--on-accent))] font-bold rounded-xl px-4 py-2.5 text-sm disabled:opacity-40";

const tempo = (min) => (min < 60 ? `${min}\u00a0min` : `${Math.floor(min / 60)}\u00a0h${min % 60 ? ` ${min % 60}\u00a0min` : ""}`);
const euros = (v) => Number(v).toLocaleString("pt-PT", { style: "currency", currency: "EUR" });
const comVirgula = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(".", ","));
const PRECO = "\\d+([.,]\\d{1,2})?";

// Listas em vez de caixas de números: no telemóvel não há zeros para apagar.
// O valor que já existe entra sempre na lista, mesmo que não seja um dos normais.
const opcoes = (lista, atual) => [...new Set([...lista, atual])].sort((a, b) => a - b);
const ate = (fim, passo = 1) => Array.from({ length: fim / passo + 1 }, (_, i) => i * passo);

function Duracao({ value, onChange }) {
  const h = Math.floor(value / 60);
  const m = value % 60;
  return (
    <fieldset className="grid grid-cols-2 gap-2 mb-2 text-zinc-400">
      <legend className="text-sm">Duração</legend>
      <select aria-label="Horas" className={field} value={h} onChange={(e) => onChange(Number(e.target.value) * 60 + m)}>
        {opcoes(ate(12), h).map((n) => <option key={n} value={n}>{n} h</option>)}
      </select>
      <select aria-label="Minutos" className={field} value={m} onChange={(e) => onChange(h * 60 + Number(e.target.value))}>
        {opcoes(ate(55, 5), m).map((n) => <option key={n} value={n}>{n} min</option>)}
      </select>
    </fieldset>
  );
}

const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
const horas = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
// O passo da grelha é a menor distância entre duas horas livres seguidas.
const passo = (slots) => Math.min(...slots.slice(1).map((s, i) => (s.livre && slots[i].livre ? minutos(s.hora) - minutos(slots[i].hora) : Infinity)).filter((d) => d > 0), 60);
const fim = (slots) => (slots.length ? horas(minutos(slots.at(-1).hora) + passo(slots)) : "19:00");
// Junta as horas livres seguidas numa só linha e mostra cada marcação uma vez.
function linhas(slots) {
  const lista = [];
  for (const s of slots) {
    const antes = lista.at(-1);
    const ate = horas(minutos(s.hora) + passo(slots));
    if (s.livre) antes?.livre ? (antes.ate = ate) : lista.push({ livre: true, de: s.hora, ate });
    else if (!s.marcacao.id || !lista.some((l) => l.marcacao?.id === s.marcacao.id)) lista.push({ de: s.hora, marcacao: s.marcacao });
  }
  return lista;
}

// Quanto demorou a última marcação deste serviço (a lista vem da mais recente para a mais antiga).
const duracaoDe = (lista, servico) => lista.find((a) => a.service === servico && a.duration)?.duration;

const today = () => new Date().toLocaleDateString("sv-SE");
const outroDia = (date, n) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("sv-SE");
};

export function formatSlot(value = "") {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/);
  return match ? `${match[3]}/${match[2]} às ${match[4]}` : value;
}

function useApi(api, url) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await api(url);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
      setError("");
    } catch (e) {
      setError(e.message || "Não foi possível carregar. Tenta outra vez.");
    }
  }, [api, url]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, load };
}

function Pessoa({ equipa, value, onChange, className = "" }) {
  if (!equipa.length) return null;
  return (
    <label className={`text-sm text-zinc-400 block ${className}`}>Profissional
      <select className={`${field} h-11 !py-0`} value={value} onChange={(e) => onChange(e.target.value)}>
        {equipa.map((n) => <option key={n}>{n}</option>)}
      </select>
    </label>
  );
}

export function Agenda({ api, baseUrl, appointments, onEdit, admin }) {
  const [date, setDate] = useState(today);
  const settings = useApi(api, `${baseUrl}/api/settings`).data;
  const equipa = settings?.profissionais || [];
  const [prof, setProf] = useState("");
  const [todos, setTodos] = useState(false);
  const quem = equipa.includes(prof) ? prof : equipa[0] || "";
  const { data, error, load } = useApi(api, `${baseUrl}/api/agenda?date=${date}&prof=${encodeURIComponent(quem)}`);

  useEffect(() => {
    load();
  }, [appointments]);

  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [aviso, setAviso] = useState("");

  const fechar = useRef(null);
  const [nova, setNova] = useState(null);
  const tabela = settings?.precos || [];
  const campo = (nome) => (e) => setNova({ ...nova, [nome]: e.target.value });
  const marcar = (hora = "") => setNova({ hora, customer_name: "", phone: "", professional: quem, service: "", duration: "30", price: "" });
  async function guardarNova(e) {
    e.preventDefault();
    const { hora, ...resto } = nova;
    if (await enviar(`${baseUrl}/api/appointments`, { ...resto, appointment_date: `${date} ${hora}` })) setNova(null);
  }
  function escolher(inicio, final) {
    setDe(inicio);
    setAte(final);
    fechar.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    fechar.current?.focus({ preventScroll: true });
  }

  async function enviar(url, body, method) {
    setAviso("");
    try {
      const response = await post(api, url, body, method);
      if (!response.ok) return setAviso((await response.json()).error);
      setDe("");
      setAte("");
      load();
      return true;
    } catch {
      setAviso("Não foi possível guardar. Tenta outra vez.");
    }
  }

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <h2 className="font-bold first-letter:uppercase">{new Date(`${date}T12:00:00`).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" })}</h2>
        <div className="flex gap-1 items-center">
          <button type="button" aria-label="Semana anterior" className="shrink-0 w-10 h-11 rounded-xl border border-white/10" onClick={() => setDate(outroDia(date, -7))}>‹</button>
          <input type="date" aria-label="Escolher outro dia" className={`${field} !w-36 h-11`} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button type="button" aria-label="Semana seguinte" className="shrink-0 w-10 h-11 rounded-xl border border-white/10" onClick={() => setDate(outroDia(date, 7))}>›</button>
        </div>
      </div>
      {equipa.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Profissional">
          {equipa.map((n) => <button type="button" key={n} className="hora text-sm" aria-pressed={n === quem} onClick={() => setProf(n)}>{n}</button>)}
        </div>
      )}
      <div className="flex items-stretch gap-1 sm:gap-1.5 mb-4">
        {Array.from({ length: 7 }, (_, n) => outroDia(date, n - ((new Date(`${date}T12:00:00`).getDay() + 6) % 7))).map((dia) => {
          const d = new Date(`${dia}T12:00:00`);
          const quantas = appointments.filter((a) => a.phone !== "bloqueio" && (!quem || !a.professional || a.professional === quem) && String(a.appointment_date).startsWith(dia)).length;
          return (
            <button type="button" key={dia} className="dia" aria-pressed={dia === date} onClick={() => setDate(dia)}
              aria-label={`${d.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" })}, ${quantas} marcações`}>
              <span className="text-[11px] capitalize">{d.toLocaleDateString("pt-PT", { weekday: "short" }).slice(0, 3)}</span>
              <strong className="text-base">{d.getDate()}</strong>
              <span aria-hidden="true" className="h-1.5 flex gap-0.5">{Array.from({ length: Math.min(quantas, 3) }, (_, p) => <i key={p} className="ponto-dia" />)}</span>
            </button>
          );
        })}
      </div>
      {admin && !nova && <button type="button" className={`${primary} w-full mb-3`} onClick={() => marcar()}>+ Nova marcação</button>}
      {nova && (
        <form onSubmit={guardarNova} className="mb-3 rounded-2xl border border-white/10 bg-[var(--card2)] p-3 grid grid-cols-2 gap-2 text-sm text-zinc-400 [&>label]:min-w-0">
          <p className="col-span-2 font-bold text-white">Nova marcação neste dia</p>
          <Pessoa equipa={equipa} className="col-span-2" value={nova.professional} onChange={(v) => setNova({ ...nova, professional: v })} />
          <label className="col-span-2">Nome<input autoFocus required maxLength={100} className={field} value={nova.customer_name} onChange={campo("customer_name")} /></label>
          <label className="col-span-2">Telefone (opcional)<input type="tel" maxLength={20} className={field} value={nova.phone} onChange={campo("phone")} /></label>
          <label className="col-span-2">Serviço{tabela.length ? (
            <select required className={`${field} h-11 !py-0`} value={nova.service}
              onChange={(e) => {
                const preco = tabela.find(([n]) => n === e.target.value)?.[1];
                setNova({ ...nova, service: e.target.value, price: preco === undefined ? "" : comVirgula(preco), duration: String(duracaoDe(appointments, e.target.value) || settings?.horario.duracao || 30) });
              }}>
              <option value="">Escolhe o serviço</option>
              {tabela.map(([n, v]) => <option key={n} value={n}>{n} ({euros(v)})</option>)}
            </select>
          ) : <input required maxLength={100} className={field} value={nova.service} onChange={campo("service")} />}</label>
          <label>Hora<input type="time" required className={`${field} h-11`} value={nova.hora} onChange={campo("hora")} /></label>
          <label>Duração<select className={`${field} h-11 !py-0`} value={nova.duration} onChange={campo("duration")}>{[...new Set([15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 420, 480, Number(nova.duration)])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{tempo(m)}</option>)}</select></label>
          <label className="col-span-2">Valor em euros (opcional)<input inputMode="decimal" pattern={PRECO} className={field} value={nova.price} onChange={campo("price")} /></label>
          {aviso && <p role="alert" className="col-span-2 text-red-300">{aviso}</p>}
          <button type="button" className="rounded-xl border border-white/10 py-2.5" onClick={() => { setNova(null); setAviso(""); }}>Cancelar</button>
          <button className={primary}>Guardar</button>
        </form>
      )}
      {error && <p role="alert" className="text-red-300 text-sm">{error}</p>}
      {data && data.length === 0 && <p className="text-zinc-400 text-sm">Fechado neste dia.</p>}
      <ol className="space-y-2">
        {linhas(data || []).map((l) => {
          if (l.livre) return (
            <li key={l.de}>
              <button type="button" className="livre" disabled={!admin} onClick={() => marcar(l.de)}>
                <span className="font-bold tabular-nums">{l.de} – {l.ate}</span>
                <span>{admin ? "Livre · marcar" : "Livre"}</span>
              </button>
            </li>
          );
          const m = l.marcacao, bloqueio = m.phone === "bloqueio";
          return (
            <li key={`${l.de}-${m.id || ""}`} className={`bloco ${bloqueio ? "bloco-fechado" : ""}`}>
              <strong className="tabular-nums text-base">{m.appointment_date?.slice(-5) || l.de}</strong>
              <div className="flex-1 min-w-0">
                <p className="font-bold break-words">{bloqueio ? "Não atendo" : m.customer_name}</p>
                <p className="text-xs text-zinc-400">{bloqueio ? "Fechado por ti" : m.service}{m.duration ? ` · ${tempo(m.duration)}` : ""}{equipa.length > 0 && !m.professional ? (bloqueio ? " · toda a equipa" : " · sem profissional") : ""}</p>
                {/^\d{9,}$/.test(m.phone) && <a className="text-xs underline inline-block py-1" href={`tel:+${m.phone.length === 9 ? "351" : ""}${m.phone}`}>{m.phone}</a>}
              </div>
              {bloqueio ? admin && (
                <button type="button" className="shrink-0 rounded-lg border border-white/10 bg-[var(--card2)] px-3 py-2" onClick={() => enviar(`${baseUrl}/api/appointments/${m.id}`, { cancelar: true }, "PUT")}>Abrir</button>
              ) : m.id && (
                <button type="button" className="shrink-0 rounded-lg border border-white/10 bg-[var(--card2)] px-3 py-2" aria-label={`Editar a marcação de ${m.customer_name}`} onClick={() => onEdit(m)}>Editar</button>
              )}
            </li>
          );
        })}
      </ol>
      {admin && data?.length > 0 && (
        <form className="mt-4 border-t border-white/10 pt-3" onSubmit={(e) => { e.preventDefault(); enviar(`${baseUrl}/api/block`, { date, de, ate, professional: todos ? "" : quem }); }}>
          <p className="text-sm font-bold">Vais almoçar ou sair mais cedo?</p>
          <p className="text-xs text-zinc-400 mb-2">Fecha essas horas neste dia. A IA deixa de as dar aos clientes.</p>
          <div className="flex flex-wrap gap-2 mb-2">
            <button type="button" className="hora text-sm" onClick={() => escolher("13:00", "14:00")}>Almoço 13h–14h</button>
            <button type="button" className="hora text-sm" onClick={() => escolher("17:00", fim(data))}>Sair às 17h</button>
          </div>
          {equipa.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-zinc-400 mb-2"><input type="checkbox" className="w-6 h-6" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Fechar para toda a equipa (senão, só {quem})</label>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end text-sm text-zinc-400 [&>label]:min-w-0">
            <label>Das<input type="time" required className={`${field} h-11`} value={de} onChange={(e) => setDe(e.target.value)} /></label>
            <label>Até<input type="time" required className={`${field} h-11`} value={ate} onChange={(e) => setAte(e.target.value)} /></label>
            <button ref={fechar} className={`${primary} h-11 col-span-2 sm:col-span-1`}>{de && ate ? `Fechar das ${de} às ${ate}` : "Fechar horas"}</button>
          </div>
          {aviso && !nova && <p role="alert" className="text-red-300 text-sm mt-2">{aviso}</p>}
        </form>
      )}
    </section>
  );
}

export function Definicoes({ api, baseUrl, onSaved }) {
  const { data, error } = useApi(api, `${baseUrl}/api/settings`);
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (data) setForm({ ...data, equipa: (data.profissionais || []).join("\n"), precos: data.precos.map(([n, v]) => [n, comVirgula(v)]) });
  }, [data]);

  if (error) return <p role="alert" className="text-red-300 text-sm">{error}</p>;
  if (!form) return <p className="text-zinc-400 text-sm">A carregar…</p>;

  const horario = (patch) => setForm({ ...form, horario: { ...form.horario, ...patch } });
  const preco = (i, j, value) =>
    setForm({ ...form, precos: form.precos.map((p, x) => (x === i ? p.map((v, y) => (y === j ? value : v)) : p)) });

  async function save(e) {
    e.preventDefault();
    const response = await api(`${baseUrl}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, profissionais: form.equipa.split("\n") })
    });
    const body = await response.json();
    setMessage(response.ok ? "Guardado." : body.error);
    if (response.ok) onSaved();
  }

  return (
    <>
    <form onSubmit={save} className="grid gap-4 xl:grid-cols-2 items-start">
      <section className={card}>
        <h2 className="font-bold mb-3">Serviços e preços</h2>
        {form.precos.map(([nome, valor], i) => (
          <div key={i} className="flex flex-wrap sm:flex-nowrap gap-2 mb-3 sm:mb-2">
            <input aria-label="Serviço" className={`${field} basis-full sm:basis-auto`} value={nome} onChange={(e) => preco(i, 0, e.target.value)} required />
            <input aria-label="Preço em euros" inputMode="decimal" pattern={PRECO} title="Exemplo: 15 ou 15,50" className={`${field} !w-24 text-right`} value={valor} onChange={(e) => preco(i, 1, e.target.value)} required />
            <span className="self-center text-zinc-400 text-sm">€</span>
            <button type="button" className="text-zinc-400 text-sm px-2" onClick={() => setForm({ ...form, precos: form.precos.filter((_, x) => x !== i) })}>
              Remover
            </button>
          </div>
        ))}
        <button type="button" className="text-purple-300 text-sm" onClick={() => setForm({ ...form, precos: [...form.precos, ["", 0]] })}>
          Adicionar serviço
        </button>
      </section>

      <section className={card}>
        <h2 className="font-bold mb-1">Equipa ou salas</h2>
        <p className="text-sm text-zinc-400 mb-2">Só se atendem várias pessoas ao mesmo tempo. Um nome por linha; cada um fica com a sua agenda. Vazio = uma só agenda.</p>
        <textarea aria-label="Nomes da equipa ou das salas" rows={4} className={field} value={form.equipa} onChange={(e) => setForm({ ...form, equipa: e.target.value })} />
        <button className={`${primary} mt-2`}>Guardar alterações</button>
      </section>

      <section className={card}>
        <h2 className="font-bold mb-1">O meu WhatsApp</h2>
        <p className="text-sm text-zinc-400 mb-2">
          {form.whatsappLigado
            ? "Está ligado: as respostas aos clientes saem do teu número."
            : "Escreve o número de WhatsApp da tua empresa e carrega em «Guardar alterações». Depois falamos contigo para o ligar: vais receber um código por SMS."}
        </p>
        <label className="text-sm text-zinc-400">Número de WhatsApp da empresa
          <input type="tel" className={field} maxLength={20} placeholder="+351 912 345 678" pattern="\+?[0-9 ]{9,20}" title="Só algarismos, por exemplo +351 912 345 678" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
        </label>
        {!form.whatsappLigado && <p className="text-xs text-zinc-400 mt-2">Atenção: depois de ligado, esse número deixa de funcionar na aplicação WhatsApp do telemóvel e as conversas passam a aparecer aqui. Se queres continuar a usar o teu WhatsApp no telemóvel, escreve outro número.</p>}
      </section>

      <section className={card}>
        <h2 className="font-bold mb-3">Empresa, horário e morada</h2>
        <div className="grid gap-2 mb-3 text-sm text-zinc-400">
          <label>Nome da empresa<input className={field} maxLength={60} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required /></label>
          <label>O que fazes<input className={field} maxLength={100} value={form.ramo} onChange={(e) => setForm({ ...form, ramo: e.target.value })} required /></label>
          <label>Telefone<input type="tel" className={field} maxLength={30} value={form.telefone} onChange={(e) => setForm({ ...form, telefone: e.target.value })} /></label>
        </div>
        <div className="flex flex-wrap gap-2 mb-3">
          {DIAS.map((nome, dia) => {
            const on = form.horario.dias.includes(dia);
            return (
              <button key={nome} type="button" aria-pressed={on}
                className={`rounded-lg px-3 py-2 text-sm border ${on ? "border-purple-500 bg-purple-500/20" : "border-white/10 text-zinc-400"}`}
                onClick={() => horario({ dias: on ? form.horario.dias.filter((d) => d !== dia) : [...form.horario.dias, dia] })}>
                {nome}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end text-sm text-zinc-400 [&>label]:min-w-0">
          <label>Abre<input type="time" className={`${field} h-11`} value={form.horario.abre} onChange={(e) => horario({ abre: e.target.value })} /></label>
          <label>Fecha<input type="time" className={`${field} h-11`} value={form.horario.fecha} onChange={(e) => horario({ fecha: e.target.value })} /></label>
          <label className="col-span-2 sm:col-span-1">Duração normal<select className={`${field} h-11 !py-0`} value={form.horario.duracao} onChange={(e) => horario({ duracao: Number(e.target.value) })}>
            {opcoes(ate(240, 15).slice(1), form.horario.duracao).map((n) => <option key={n} value={n}>{tempo(n)}</option>)}
          </select></label>
        </div>
        <p className="text-xs text-zinc-400 mt-1 mb-3">Duração normal: quanto demora um serviço. A agenda divide o dia em horários deste tamanho.</p>
        <label className="text-sm text-zinc-400 block mb-4">
          Morada
          <input className={field} value={form.morada} onChange={(e) => setForm({ ...form, morada: e.target.value })} />
        </label>
        <div className="mb-4">
          <p className="text-sm text-zinc-400 mb-1">Dias em que fechas (férias, feriado municipal)</p>
          {form.fechados.map((dia) => (
            <button key={dia} type="button" className="mr-2 mb-2 rounded-lg border border-white/10 px-3 py-1 text-sm"
              aria-label={`Remover ${dia}`} onClick={() => setForm({ ...form, fechados: form.fechados.filter((d) => d !== dia) })}>
              {dia.split("-").reverse().join("/")} ×
            </button>
          ))}
          <input type="date" aria-label="Adicionar dia fechado" className={field}
            onChange={(e) => e.target.value && setForm({ ...form, fechados: [...new Set([...form.fechados, e.target.value])].sort() })} />
          <p className="text-xs text-zinc-400 mt-1">Os feriados nacionais já contam.</p>
        </div>
        <button className={primary}>Guardar alterações</button>
        <p role="status" className="text-sm mt-2">{message}</p>
      </section>
    </form>
    <MudarSenha api={api} baseUrl={baseUrl} />
    </>
  );
}

function MudarSenha({ api, baseUrl }) {
  const [atual, setAtual] = useState("");
  const [nova, setNova] = useState("");
  const [aviso, setAviso] = useState("");

  async function guardar(e) {
    e.preventDefault();
    setAviso("");
    try {
      const response = await post(api, `${baseUrl}/api/password`, { atual, nova });
      if (!response.ok) return setAviso((await response.json()).error);
      setAtual("");
      setNova("");
      setAviso("Palavra-passe mudada.");
    } catch {
      setAviso("Não foi possível guardar. Tenta outra vez.");
    }
  }

  return (
    <details className="mt-4 max-w-md">
    <summary className="cursor-pointer text-sm text-zinc-400 underline py-2">Mudar palavra-passe</summary>
    <form onSubmit={guardar} className={`${card} mt-2 space-y-3`}>
      <label className="text-sm text-zinc-400 block">Palavra-passe atual
        <input type="password" autoComplete="current-password" className={field} value={atual} onChange={(e) => setAtual(e.target.value)} required />
      </label>
      <label className="text-sm text-zinc-400 block">Palavra-passe nova (8 ou mais)
        <input type="password" autoComplete="new-password" className={field} value={nova} onChange={(e) => setNova(e.target.value)} required minLength={8} />
      </label>
      <button className={primary}>Mudar palavra-passe</button>
      <p role="status" className="text-sm">{aviso}</p>
    </form>
    </details>
  );
}

const post = (api, url, body, method = "POST") =>
  api(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function Experimentar({ api, baseUrl }) {
  const [history, setHistory] = useState([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(e, pronta) {
    e.preventDefault();
    const pergunta = (pronta || text).trim();
    if (!pergunta || busy) return;
    const next = [...history, { role: "user", content: pergunta }];
    setBusy(true);
    setError("");
    try {
      const response = await post(api, `${baseUrl}/api/teste`, { history: next });
      const body = await response.json();
      if (!response.ok) return setError(body.error);
      setHistory([...next, { role: "assistant", content: body.reply }]);
      setText("");
    } catch {
      setError("Não foi possível enviar. Tenta outra vez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${card} max-w-xl`}>
      <h2 className="font-bold mb-1">Experimentar a assistente</h2>
      <p className="text-sm text-zinc-400 mb-3">Escreve como se fosses um cliente. É um teste: nada é enviado para o WhatsApp nem fica na agenda.</p>
      {history.length === 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {["Quanto custa?", "Têm vaga amanhã às 15h?", "Que horários fazem?"].map((p) => (
            <button type="button" key={p} className="hora text-sm" disabled={busy} onClick={(e) => send(e, p)}>{p}</button>
          ))}
        </div>
      )}
      <ul className="space-y-2 mb-3" aria-live="polite">
        {history.map((m, i) => (
          <li key={i} className={`rounded-xl p-3 text-sm max-w-[85%] ${m.role === "user" ? "ml-auto bg-purple-500/20" : "bg-[var(--bg)]"}`}>{m.content}</li>
        ))}
      </ul>
      {error && <p role="alert" className="text-red-300 text-sm mb-2">{error}</p>}
      <form onSubmit={send} className="flex gap-2">
        <input aria-label="Mensagem de teste" className={field} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
        <button className={primary} disabled={busy}>{busy ? "A responder…" : "Enviar"}</button>
      </form>
    </section>
  );
}

const CLIENTE_NOVO = { nome: "", ramo: "", email: "", password: "" };

export function Clientes({ api, baseUrl }) {
  const { data, error, load } = useApi(api, `${baseUrl}/api/clientes`);
  const [form, setForm] = useState(CLIENTE_NOVO);
  const [message, setMessage] = useState("");

  async function create(e) {
    e.preventDefault();
    const response = await post(api, `${baseUrl}/api/clientes`, form);
    const body = await response.json();
    setMessage(response.ok ? `Conta criada para ${form.email}.` : body.error);
    if (!response.ok) return;
    setForm(CLIENTE_NOVO);
    load();
  }

  async function saveNumber(e, id) {
    e.preventDefault();
    const phoneNumberId = new FormData(e.currentTarget).get("numero");
    const response = await post(api, `${baseUrl}/api/clientes/${id}/numero`, { phoneNumberId }, "PUT");
    const body = await response.json();
    setMessage(response.ok ? "Número guardado." : body.error);
    load();
  }

  const input = (name, label, type = "text") => (
    <label className="text-sm text-zinc-400 block">{label}
      <input type={type} autoComplete="off" className={field} value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} required minLength={name === "password" ? 8 : undefined} />
    </label>
  );

  return (
    <div className="grid gap-4 xl:grid-cols-2 items-start">
      <form onSubmit={create} className={`${card} space-y-3`}>
        <h2 className="font-bold">Nova empresa cliente</h2>
        <p className="text-sm text-zinc-400">Para quem te contrata (por exemplo, um estúdio de unhas). Cada empresa tem o seu painel e não vê os teus dados.</p>
        {input("nome", "Nome da empresa")}
        {input("ramo", "O que faz (ex.: barbearia)")}
        {input("email", "Email para entrar", "email")}
        {input("password", "Palavra-passe provisória (8 ou mais)")}
        <p className="text-xs text-zinc-400">No primeiro acesso, o cliente escolhe uma palavra-passe nova.</p>
        <button className={primary}>Criar conta</button>
        <p role="status" className="text-sm">{message}</p>
      </form>

      <section className={card}>
        <h2 className="font-bold mb-3">Empresas que usam o teu sistema</h2>
        {error && <p role="alert" className="text-red-300 text-sm">{error}</p>}
        {data?.length === 0 && <p className="text-zinc-400 text-sm">Ainda não criaste nenhuma.</p>}
        <ul className="space-y-3">
          {data?.map((c) => (
            <li key={c.id} className="border border-white/10 rounded-xl p-3 text-sm">
              <strong>{c.nome}</strong>
              <p className="text-zinc-400 mb-2">{c.email}</p>
              {c.whatsapp && <p className="mb-2">Número que quer ligar: <strong>{c.whatsapp}</strong></p>}
              <form onSubmit={(e) => saveNumber(e, c.id)} className="flex gap-2">
                <input name="numero" aria-label={`ID do número de WhatsApp de ${c.nome}`} placeholder="ID do número de WhatsApp" inputMode="numeric" className={field} defaultValue={c.phoneNumberId} />
                <button className="text-purple-300 px-2">Guardar</button>
              </form>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function ConfirmarMarcacao({ api, baseUrl, conversation, appointments = [], onClose, onDone }) {
  const settings = useApi(api, `${baseUrl}/api/settings`);
  // Já vem com o dia e a hora que o cliente pediu; a pessoa confirma ou muda.
  const pedido = conversation.pedido || {};
  const [date, setDate] = useState(() => (pedido.data >= today() ? pedido.data : today()));
  const equipa = settings.data?.profissionais || [];
  const [prof, setProf] = useState("");
  const quem = equipa.includes(prof) ? prof : equipa[0] || "";
  const agenda = useApi(api, `${baseUrl}/api/agenda?date=${date}&prof=${encodeURIComponent(quem)}`);
  const [hora, setHora] = useState(() => (pedido.data && pedido.data < today() ? "" : pedido.hora || ""));
  const [servico, setServico] = useState(pedido.servico || "");
  const [detalhe, setDetalhe] = useState(pedido.zona || "");
  const [duracao, setDuracao] = useState("");
  const [price, setPrice] = useState(null); // null: segue o preço da lista
  const [error, setError] = useState("");

  const precos = settings.data?.precos || [];
  // Sem lista de preços escreve-se o serviço; com lista, o valor do select tem de ser um dos nomes.
  const semLista = settings.data && !precos.length;
  const parecido = precos.find(([n]) => pedido.zona && n.toLowerCase().includes(pedido.zona))?.[0];
  // Sem zona, serve o único preço que tenha o nome do serviço pedido.
  const doServico = pedido.servico ? precos.filter(([n]) => n.toLowerCase().includes(pedido.servico.toLowerCase())) : [];
  // Senão, o último serviço da lista que foi dito na conversa (o nome mais comprido ganha).
  const falado = [...(conversation.history || [])].reverse()
    .map((m) => precos.map(([n]) => n).filter((n) => String(m.content || "").toLowerCase().includes(n.toLowerCase())).sort((a, b) => b.length - a.length)[0])
    .find(Boolean);
  const escolhido = semLista || precos.some(([n]) => n === servico) ? servico : parecido || (doServico.length === 1 ? doServico[0][0] : falado || "");
  const tabelado = precos.find(([n]) => n === escolhido)?.[1];
  const valor = price === null ? (tabelado === undefined ? "" : comVirgula(tabelado)) : price;
  const demora = duracao === "" ? duracaoDe(appointments, escolhido) || settings.data?.horario.duracao || 60 : Number(duracao);
  const ocupadas = agenda.data?.filter((s) => !s.livre).map((s) => s.hora) || [];

  async function confirm(e) {
    e.preventDefault();
    const response = await api(`${baseUrl}/api/confirm-appointment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name: conversation.customer_name || conversation.profile_name || "Cliente",
        phone: conversation.phone,
        service: escolhido.toLowerCase().includes(detalhe.trim().toLowerCase()) ? escolhido : `${escolhido} ${detalhe.trim()}`,
        appointment_date: `${date} ${hora}`,
        duration: demora,
        professional: quem,
        price: valor
      })
    });
    const body = await response.json();
    if (!response.ok) return setError(body.error);
    onDone(body.warning || "Marcação confirmada");
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirmar marcação">
      <form onSubmit={confirm} className={`${card} w-full max-w-sm space-y-3`}>
        <h2 className="font-bold text-lg">Confirmar marcação de {conversation.customer_name || conversation.profile_name || conversation.phone}</h2>
        <p className="text-xs text-zinc-400">Ao confirmar, o cliente recebe uma mensagem no WhatsApp.</p>
        {pedido.servico && <p className="text-sm">O cliente pediu: <strong>{pedido.servico} {pedido.zona}</strong></p>}
        {semLista ? (
          <label className="text-sm text-zinc-400 block">Serviço
            <input className={field} value={servico} required maxLength={60} onChange={(e) => setServico(e.target.value)} />
          </label>
        ) : (
        <select aria-label="Serviço" className={field} value={escolhido} required autoFocus
          onChange={(e) => {
            setServico(e.target.value);
            const v = precos.find(([n]) => n === e.target.value)?.[1];
            setPrice(v === undefined ? "" : comVirgula(v));
          }}>
          <option value="">Escolhe o serviço</option>
          {precos.map(([n, v]) => <option key={n} value={n}>{n} ({euros(v)})</option>)}
        </select>
        )}
        <label className="text-sm text-zinc-400 block">Zona ou detalhe
          <input className={field} value={detalhe} maxLength={60} placeholder="opcional" onChange={(e) => setDetalhe(e.target.value)} />
        </label>
        <label className="text-sm text-zinc-400 block">Dia
          <input type="date" min={today()} className={field} value={date} onChange={(e) => { setDate(e.target.value); setHora(""); }} required />
        </label>
        <label className="text-sm text-zinc-400 block">Começa às
          <input type="time" className={field} value={hora} onChange={(e) => setHora(e.target.value)} required />
        </label>
        <Pessoa equipa={equipa} value={quem} onChange={setProf} />
        {ocupadas.length > 0 && <p className="text-xs text-zinc-400">Já ocupado neste dia: {ocupadas.join(", ")}</p>}
        <Duracao value={demora} onChange={(v) => setDuracao(String(v))} />
        <label className="text-sm text-zinc-400 block">Valor (€)
          <input inputMode="decimal" pattern={PRECO} title="Exemplo: 15 ou 15,50" className={field} value={valor} onChange={(e) => setPrice(e.target.value)} required />
        </label>
        {(error || settings.error || agenda.error) && <p role="alert" className="text-red-300 text-sm">{error || settings.error || agenda.error}</p>}
        <div className="rodape flex justify-end gap-2">
          <button type="button" className="text-zinc-400 text-sm px-3" onClick={onClose}>Cancelar</button>
          <button className={primary} disabled={!hora || !escolhido.trim()}>Confirmar marcação</button>
        </div>
      </form>
    </div>
  );
}

export function EditarMarcacao({ api, baseUrl, marcacao, appointments = [], onClose, onDone }) {
  const [dia, hora] = String(marcacao.appointment_date || "").split(" ");
  const [form, setForm] = useState({
    date: /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : today(),
    hora: hora || "",
    duration: marcacao.duration || 60,
    service: marcacao.service || "",
    professional: marcacao.professional || "",
    price: comVirgula(Number(marcacao.price) || 0)
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const change = (name) => (e) => setForm({ ...form, [name]: e.target.value });
  const settings = useApi(api, `${baseUrl}/api/settings`).data;
  const tabela = settings?.precos || [];

  async function send(body, message) {
    setBusy(true);
    setError("");
    try {
      const response = await post(api, `${baseUrl}/api/appointments/${marcacao.id}`, body, "PUT");
      if (response.ok) return onDone(message);
      const { error: aviso } = await response.json();
      if (response.status === 409 && window.confirm(`${aviso.replace(/\.$/, "")}. Guardar mesmo assim?`)) return send({ ...body, forcar: true }, message);
      setError(aviso);
    } catch {
      setError("Não foi possível guardar. Tenta outra vez.");
    } finally {
      setBusy(false);
    }
  }

  function save(e) {
    e.preventDefault();
    send({ appointment_date: `${form.date} ${form.hora}`, duration: Number(form.duration), service: form.service, price: form.price, professional: form.professional || settings?.profissionais?.[0] || "" }, "Marcação alterada");
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Editar marcação">
      <form onSubmit={save} className={`${card} w-full max-w-sm max-h-full overflow-y-auto text-sm`}>
        <h2 className="font-bold mb-3">Editar marcação de {marcacao.customer_name || "cliente"}</h2>
        {/^\d{9,}$/.test(marcacao.phone) && <p className="mb-3">Telefone: <a className="underline inline-block py-1" href={`tel:+${marcacao.phone.length === 9 ? "351" : ""}${marcacao.phone}`}>{marcacao.phone}</a></p>}
        <div className="grid grid-cols-2 gap-2 mb-2">
          <label className="text-zinc-400">Dia<input type="date" className={field} value={form.date} onChange={change("date")} required /></label>
          <label className="text-zinc-400">Hora<input type="time" className={field} value={form.hora} onChange={change("hora")} required /></label>
        </div>
        <Pessoa equipa={settings?.profissionais || []} className="mb-2" value={form.professional} onChange={(v) => setForm({ ...form, professional: v })} />
        <Duracao value={Number(form.duration)} onChange={(v) => setForm({ ...form, duration: v })} />
        <label className="text-zinc-400 block mb-2">Serviço<input className={field} list="servicos" maxLength={100} value={form.service} required
          onChange={(e) => {
            const preco = tabela.find(([n]) => n === e.target.value)?.[1];
            setForm({ ...form, service: e.target.value, ...(preco === undefined ? {} : { price: comVirgula(preco), duration: duracaoDe(appointments, e.target.value) || settings?.horario.duracao || 30 }) });
          }} /></label>
        <datalist id="servicos">{tabela.map(([n, v]) => <option key={n} value={n}>{euros(v)}</option>)}</datalist>
        <label className="text-zinc-400 block mb-3">Valor em euros<input inputMode="decimal" pattern={PRECO} title="Exemplo: 15 ou 15,50" className={field} value={form.price} onChange={change("price")} required /></label>
        <p className="text-xs text-zinc-400 mb-3">O cliente não recebe mensagem automática: avisa-o se mudares a hora.</p>
        {error && <p role="alert" className="text-red-300 mb-2">{error}</p>}
        <div className="flex gap-2 mb-2">
          <button className={`${primary} flex-1`} disabled={busy}>Guardar</button>
          <button type="button" className="rounded-xl border border-white/10 px-4" onClick={onClose}>Fechar</button>
        </div>
        <button type="button" disabled={busy} className="w-full rounded-xl border border-red-400/40 text-red-300 py-2.5" onClick={() => window.confirm("Retirar esta marcação da agenda e das contas?") && send({ cancelar: true }, "Marcação retirada")}>
          Não veio ou desmarcou
        </button>
      </form>
    </div>
  );
}
