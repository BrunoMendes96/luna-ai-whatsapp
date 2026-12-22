import { useCallback, useEffect, useState } from "react";

const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const card = "bg-[#0b1023] border border-zinc-800 rounded-2xl p-4";
const field = "bg-[#050816] border border-white/10 rounded-xl p-2.5 text-sm w-full";
const primary = "bg-purple-500 text-white font-bold rounded-xl px-4 py-2.5 text-sm disabled:opacity-40";

const today = () => new Date().toLocaleDateString("sv-SE");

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

export function Agenda({ api, baseUrl, appointments }) {
  const [date, setDate] = useState(today);
  const { data, error } = useApi(api, `${baseUrl}/api/agenda?date=${date}&v=${appointments.length}`);

  return (
    <section className={card}>
      <label className="text-sm text-zinc-400 block mb-4 max-w-[220px]">
        Dia
        <input type="date" className={`${field} mt-1`} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-red-300 text-sm">{error}</p>}
      {data && data.length === 0 && <p className="text-zinc-400 text-sm">Fechado neste dia.</p>}
      <ul className="space-y-2">
        {data?.map((slot) => (
          <li key={slot.hora} className={`flex gap-4 rounded-xl border p-3 text-sm ${slot.livre ? "border-white/10" : "border-purple-500 bg-purple-500/10"}`}>
            <strong className="w-12">{slot.hora}</strong>
            <span className={slot.livre ? "text-zinc-500" : ""}>
              {slot.livre ? "Livre" : `${slot.marcacao.customer_name}: ${slot.marcacao.service}`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Definicoes({ api, baseUrl, onSaved }) {
  const { data, error } = useApi(api, `${baseUrl}/api/settings`);
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  if (error) return <p role="alert" className="text-red-300 text-sm">{error}</p>;
  if (!form) return <p className="text-zinc-400 text-sm">A carregar...</p>;

  const horario = (patch) => setForm({ ...form, horario: { ...form.horario, ...patch } });
  const preco = (i, j, value) =>
    setForm({ ...form, precos: form.precos.map((p, x) => (x === i ? p.map((v, y) => (y === j ? value : v)) : p)) });

  async function save(e) {
    e.preventDefault();
    const response = await api(`${baseUrl}/api/settings`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form)
    });
    const body = await response.json();
    setMessage(response.ok ? "Guardado." : body.error);
    if (response.ok) onSaved();
  }

  return (
    <form onSubmit={save} className="grid gap-4 xl:grid-cols-2 items-start">
      <section className={card}>
        <h2 className="font-bold mb-3">Serviços e preços</h2>
        {form.precos.map(([nome, valor], i) => (
          <div key={i} className="flex gap-2 mb-2">
            <input aria-label="Serviço" className={field} value={nome} onChange={(e) => preco(i, 0, e.target.value)} required />
            <input aria-label="Preço em euros" type="number" min="0" step="0.5" className={`${field} !w-24`} value={valor} onChange={(e) => preco(i, 1, e.target.value)} required />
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
        <h2 className="font-bold mb-3">Horário e morada</h2>
        <div className="flex flex-wrap gap-2 mb-3">
          {DIAS.map((nome, dia) => {
            const on = form.horario.dias.includes(dia);
            return (
              <button key={nome} type="button" aria-pressed={on}
                className={`rounded-lg px-3 py-2 text-sm border ${on ? "border-purple-500 bg-purple-500/20" : "border-white/10 text-zinc-500"}`}
                onClick={() => horario({ dias: on ? form.horario.dias.filter((d) => d !== dia) : [...form.horario.dias, dia] })}>
                {nome}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-3 gap-2 mb-3 text-sm text-zinc-400">
          <label>Abre<input type="time" className={field} value={form.horario.abre} onChange={(e) => horario({ abre: e.target.value })} /></label>
          <label>Fecha<input type="time" className={field} value={form.horario.fecha} onChange={(e) => horario({ fecha: e.target.value })} /></label>
          <label>Minutos por marcação<input type="number" min="15" max="240" step="15" className={field} value={form.horario.duracao} onChange={(e) => horario({ duracao: Number(e.target.value) })} /></label>
        </div>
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
          <p className="text-xs text-zinc-500 mt-1">Os feriados nacionais já contam.</p>
        </div>
        <button className={primary}>Guardar alterações</button>
        <p role="status" className="text-sm mt-2">{message}</p>
      </section>
    </form>
  );
}

export function ConfirmarMarcacao({ api, baseUrl, conversation, onClose, onDone }) {
  const settings = useApi(api, `${baseUrl}/api/settings`);
  const [date, setDate] = useState(today);
  const agenda = useApi(api, `${baseUrl}/api/agenda?date=${date}`);
  const [hora, setHora] = useState("");
  const [servico, setServico] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");

  const precos = settings.data?.precos || [];
  const livres = agenda.data?.filter((s) => s.livre) || [];

  async function confirm(e) {
    e.preventDefault();
    const response = await api(`${baseUrl}/api/confirm-appointment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name: conversation.customer_name || conversation.profile_name || "Cliente",
        phone: conversation.phone,
        service: servico,
        appointment_date: `${date} ${hora}`,
        price
      })
    });
    const body = await response.json();
    if (!response.ok) return setError(body.error);
    onDone(body.warning || "Marcação confirmada");
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirmar marcação">
      <form onSubmit={confirm} className={`${card} w-full max-w-sm space-y-3`}>
        <h2 className="font-bold text-lg">Confirmar marcação</h2>
        <select aria-label="Serviço" className={field} value={servico} required autoFocus
          onChange={(e) => {
            setServico(e.target.value);
            setPrice(precos.find(([n]) => n === e.target.value)?.[1] ?? "");
          }}>
          <option value="">Escolhe o serviço</option>
          {precos.map(([n, v]) => <option key={n} value={n}>{n} ({v} €)</option>)}
        </select>
        <input aria-label="Dia" type="date" min={today()} className={field} value={date} onChange={(e) => { setDate(e.target.value); setHora(""); }} required />
        <select aria-label="Hora" className={field} value={hora} onChange={(e) => setHora(e.target.value)} required>
          <option value="">{livres.length ? "Escolhe a hora livre" : "Sem horas livres neste dia"}</option>
          {livres.map((s) => <option key={s.hora}>{s.hora}</option>)}
        </select>
        <input aria-label="Valor em euros" type="number" min="0" step="0.5" placeholder="Valor em euros" className={field} value={price} onChange={(e) => setPrice(e.target.value)} required />
        {(error || settings.error || agenda.error) && <p role="alert" className="text-red-300 text-sm">{error || settings.error || agenda.error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="text-zinc-400 text-sm px-3" onClick={onClose}>Cancelar</button>
          <button className={primary} disabled={!hora || !servico}>Confirmar marcação</button>
        </div>
      </form>
    </div>
  );
}
