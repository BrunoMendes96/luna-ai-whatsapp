import Aparencia from "./Aparencia";
import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import { Agenda, Definicoes, Experimentar, Clientes, ConfirmarMarcacao, EditarMarcacao, formatSlot } from "./Gestao.jsx";

const API_URL = import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "http://localhost:3000" : window.location.origin);

// Versões antigas guardavam a senha no navegador.
localStorage.removeItem("saved_password");

function readSession() {
  try {
    const saved = JSON.parse(localStorage.getItem("luna_admin"));
    return saved?.token ? saved : null;
  } catch {
    return null;
  }
}

const socket = io(API_URL, {
  transports: ["websocket", "polling"],
  autoConnect: false,
  auth: (send) => send({ token: readSession()?.token })
});

async function authFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...options.headers, Authorization: `Bearer ${readSession()?.token}` }
  });

  if (response.status === 401) {
    localStorage.removeItem("luna_admin");
    window.location.reload();
  }

  return response;
}

function mediaUrl(id) {
  return `${API_URL}/api/media/${id}?token=${readSession()?.mediaToken}`;
}

const STATUS_OPTIONS = [
  "Novo Lead",
  "Em Atendimento",
  "Aguardando Confirmação",
  "Fechado",
  "Perdido"
];

const STATUS_LABELS = { "Novo Lead": "Novo contacto", "Aguardando Confirmação": "A aguardar confirmação" };
const statusLabel = (status) => STATUS_LABELS[status] || status;


function formatMoney(value) {
  return Number(value || 0).toLocaleString("pt-PT", {
    style: "currency",
    currency: "EUR"
  });
}

function formatTime(date) {
  if (!date) return "";
  return new Date(date).toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatDateTime(date) {
  if (!date) return "Sem atividade";
  return new Date(date).toLocaleString("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function playBeep() {
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const audio = new AudioContextClass();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    oscillator.type = "sine";
    oscillator.frequency.value = 920;
    oscillator.connect(gain);
    gain.connect(audio.destination);

    gain.gain.setValueAtTime(0.15, audio.currentTime);
    oscillator.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5);
    oscillator.stop(audio.currentTime + 0.5);
  } catch (error) {
    console.log("Som bloqueado:", error.message);
  }
}

function getLeadName(conversation) {
  return conversation?.customer_name || conversation?.profile_name || "Cliente";
}

function getLastMessage(conversation) {
  if (!conversation?.history?.length) return "Sem mensagens";
  const ultima = conversation.history[conversation.history.length - 1];
  if (ultima?.type === "audio") return "🎤 Áudio";
  if (ultima?.type === "image") return "📷 Fotografia";
  return ultima?.content || "Sem mensagens";
}

function getLastMessageTime(conversation) {
  if (!conversation?.history?.length) return "";
  return formatTime(conversation.history[conversation.history.length - 1]?.created_at);
}

// O WhatsApp ignora a rotação gravada pelo telemóvel: a fotografia é endireitada antes de sair.
async function endireitar(file) {
  if (!/^image\/(jpeg|heic|heif)$/i.test(file.type)) return file;

  try {
    const imagem = await createImageBitmap(file, { imageOrientation: "from-image" });
    const escala = Math.min(1, 2048 / Math.max(imagem.width, imagem.height));
    const tela = document.createElement("canvas");
    tela.width = Math.round(imagem.width * escala);
    tela.height = Math.round(imagem.height * escala);
    tela.getContext("2d").drawImage(imagem, 0, 0, tela.width, tela.height);
    const blob = await new Promise((resolve) => tela.toBlob(resolve, "image/jpeg", 0.9));
    return blob ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

function BotaoIA({ conversation, onToggle }) {
  const off = conversation.ia_off;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle(conversation.phone, !off);
      }}
      aria-label={off ? "IA desligada neste contacto. Ligar" : "IA ligada neste contacto. Desligar"}
      className={`botao-ia shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold ${off ? "border-red-500/50 bg-red-500/10 text-red-400" : "border-green-500/40 bg-green-500/10 text-green-400"}`}
    >
      {off ? "IA OFF" : "IA ON"}
    </button>
  );
}

function isAdmin(user) {
  return user?.role === "admin";
}

function isAgentOnline(agent, onlineAgents) {
  if (!agent?.email) return false;
  return Object.values(onlineAgents || {}).includes(agent.email) || agent.online;
}

function Avatar({ conversation }) {
  const customPhoto = localStorage.getItem(`avatar_${conversation.phone}`);

  if (customPhoto) {
    return (
      <img
        src={customPhoto}
        className="w-10 h-10 rounded-full object-cover border border-white/10"
        alt="Avatar"
      />
    );
  }

  const firstLetter = getLeadName(conversation).charAt(0).toUpperCase();

  return (
    <div className="w-10 h-10 rounded-full bg-purple-500 text-[rgb(var(--on-accent))] flex items-center justify-center text-sm font-bold border border-white/10">
      {firstLetter}
    </div>
  );
}

// Desenho de cada separador (traços de 24×24).
const ICONES = {
  conversas: "M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z",
  agenda: "M4 6h16v15H4zM4 11h16M8 3v5M16 3v5",
  definicoes: "M4 21V9l8-5 8 5v12M9 21v-6h6v6",
  teste: "M5 3l14 9-14 9z",
  clientes: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 0 0 0-6M22 20a6 6 0 0 0-4-5.6"
};

function App() {
  const [session, setSession] = useState(readSession);

  const [email, setEmail] = useState(localStorage.getItem("saved_email") || "");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [mustChange, setMustChange] = useState(false);
  // A entrada pode estar deslizada até ao formulário; o painel abre sempre no topo.
  useEffect(() => { window.scrollTo(0, 0); }, [Boolean(session)]);

  const [conversations, setConversations] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [editing, setEditing] = useState(null);
  const [agents, setAgents] = useState([]);
  const [replyMessage, setReplyMessage] = useState({});
  const [search, setSearch] = useState("");
  const [typingUsers, setTypingUsers] = useState({});
  const [onlineUsers, setOnlineUsers] = useState({});
  const [onlineAgents, setOnlineAgents] = useState({});
  const [selectedConversation, setSelectedConversation] = useState(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [view, setView] = useState("conversas");
  const [estadoMovel, setEstadoMovel] = useState("");
  const [confirming, setConfirming] = useState(null);
  const [abriuEmpresa, setAbriuEmpresa] = useState(false);

  const interactedRef = useRef(false);
  const lastMessageCountRef = useRef(0);

  const currentUser = session?.user || null;

  useEffect(() => {
    document.documentElement.dataset.theme = currentUser?.theme || "violeta";
    document.title = currentUser?.company || "Painel de atendimento";
  }, [currentUser]);

  useEffect(() => {
    if (!("Notification" in window)) return;

    if (Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  const visibleConversations = useMemo(() => {
    if (!currentUser) return [];
    if (isAdmin(currentUser)) return conversations;

    return conversations.filter((item) => {
      return item.assigned_to_email === currentUser.email;
    });
  }, [conversations, currentUser]);

  const activeConversation = useMemo(() => {
    if (!selectedConversation?.phone) return null;
    return (
      visibleConversations.find((item) => item.phone === selectedConversation.phone) ||
      selectedConversation
    );
  }, [visibleConversations, selectedConversation]);

  const visibleAppointments = useMemo(() => {
    if (!currentUser || isAdmin(currentUser)) return appointments.filter((item) => item.phone !== "bloqueio");

    const allowedPhones = new Set(visibleConversations.map((item) => item.phone));
    return appointments.filter((item) => allowedPhones.has(item.phone));
  }, [appointments, currentUser, visibleConversations]);

  const totalRevenue = visibleAppointments.reduce((total, item) => {
    return total + Number(item.price || 0);
  }, 0);

  const averageTicket =
    visibleAppointments.length > 0 ? totalRevenue / visibleAppointments.length : 0;

  const closedLeads = visibleConversations.filter((item) => item.status === "Fechado").length;

  const activeLeads = visibleConversations.filter(
    (item) => !["Fechado", "Perdido"].includes(item.status || "Novo Lead")
  ).length;

  const statusData = STATUS_OPTIONS.map((status) => ({
    name: statusLabel(status),
    total: visibleConversations.filter((item) => (item.status || "Novo Lead") === status).length
  }));


  // No telemóvel vê-se um estado de cada vez; abre no primeiro que precisa de atenção.
  const estadoVisivel = estadoMovel ||
    ["Aguardando Confirmação", "Novo Lead", "Em Atendimento", "Fechado", "Perdido"].find((estado) =>
      visibleConversations.some((item) => (item.status || "Novo Lead") === estado)) ||
    "Novo Lead";

  function addToast(message, erro = false) {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, erro }]);

    // Os erros ficam mais tempo, para dar para ler.
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, erro ? 8000 : 3000);
  }

  async function loadConversations(options = {}) {
    try {
      const response = await authFetch(`${API_URL}/api/conversations`);
      const data = await response.json();

      if (!Array.isArray(data)) return;

      setConversations(data);

      const totalMessages = data.reduce((total, item) => {
        return total + (item.history?.length || 0);
      }, 0);

      if (
        !options.silent &&
        lastMessageCountRef.current !== 0 &&
        totalMessages > lastMessageCountRef.current
      ) {
        if (interactedRef.current) playBeep();
        addToast("Nova mensagem recebida");
      }

      lastMessageCountRef.current = totalMessages;
    } catch (error) {
      console.error(error);
    }
  }

  async function loadAppointments() {
    try {
      const response = await authFetch(`${API_URL}/api/appointments`);
      const data = await response.json();
      setAppointments(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
    }
  }

  async function loadAgents() {
    try {
      const response = await authFetch(`${API_URL}/api/agents`);
      const data = await response.json();

      setAgents(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
      setAgents([]);
    }
  }

  // Envia uma ação ao servidor; se falhar, mostra o motivo em vez de fingir que correu bem.
  async function act(path, body, done) {
    try {
      const response = await authFetch(`${API_URL}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        addToast(data.error || "Não foi possível fazer isso. Tenta outra vez.", true);
        return;
      }
      if (done) addToast(done);
      await loadConversations({ silent: true });
      return true;
    } catch {
      addToast("Sem ligação ao servidor. Tenta outra vez.", true);
    }
  }

  const updateStatus = (phone, status) => act("/api/conversations/status", { phone, status });
  const updateDetails = (phone, customer_name, notes) => act("/api/conversations/details", { phone, customer_name, notes });
  const updateTags = (phone, tags) => act("/api/conversations/tags", { phone, tags });

  async function assignAgent(phone, agentEmail) {
    if (!isAdmin(currentUser)) {
      addToast("Apenas admin pode trocar atendente");
      return;
    }

    const agent = agents.find((item) => item.email === agentEmail);
    if (!agent) return;

    const response = await authFetch(`${API_URL}/api/conversations/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone,
        assigned_to: agent.name,
        assigned_to_email: agent.email
      })
    });

    const data = await response.json();

    if (!response.ok) {
      addToast(data.error || "Erro ao atribuir atendente", true);
      return;
    }

    addToast(`Contacto atribuído para ${agent.name}`);
    await loadConversations({ silent: true });
  }

  async function autoAssignAgent(phone) {
    if (!isAdmin(currentUser)) {
      addToast("Apenas admin pode distribuir contactos");
      return;
    }

    const response = await authFetch(`${API_URL}/api/conversations/auto-assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone })
    });

    const data = await response.json();

    if (!response.ok) {
      addToast(data.error || "Erro na distribuição automática", true);
      return;
    }

    addToast(`Distribuído para ${data.agent?.name || "atendente"}`);
    await loadConversations({ silent: true });
  }

  const generateSuggestion = (phone) => act("/api/ai-suggestion", { phone }, "Sugestão pronta");
  const followUp = (phone) => act("/api/follow-up", { phone }, "Lembrete enviado");
  const toggleIA = (phone, off) => act("/api/conversations/ia", { phone, off }, off ? "IA desligada neste contacto" : "IA ligada neste contacto");
  const markAsRead = (phone) => act("/api/conversations/read", { phone });

  async function sendManualMessage(phone) {
    const message = replyMessage[phone];
    if (!message?.trim()) return;

    const response = await authFetch(`${API_URL}/api/send-message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, message })
    });

    const data = await response.json();

    if (!response.ok) {
      addToast(data.error || "Erro ao enviar mensagem", true);
      return;
    }

    setReplyMessage((prev) => ({ ...prev, [phone]: "" }));
    addToast("Mensagem enviada");
    await loadConversations({ silent: true });
  }

  function confirmAppointment(conversation) {
    setConfirming(conversation);
  }

  async function handleDragEnd(result) {
    if (!result.destination || result.destination.droppableId === result.source.droppableId) return;

    // O cartão fica logo onde foi largado; se o servidor recusar, volta a ler o estado verdadeiro.
    const status = result.destination.droppableId;
    setConversations((lista) => lista.map((c) => (c.phone === result.draggableId ? { ...c, status, last_activity: new Date().toISOString() } : c)));
    if (await updateStatus(result.draggableId, status)) addToast("Contacto movido");
    else loadConversations({ silent: true });
  }

  async function login(e) {
    e.preventDefault();
    setLoginLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password: password.trim(),
          newPassword: newPassword.trim()
        })
      });

      const data = await response.json();

      if (!response.ok) {
        if (data.mustChangePassword) setMustChange(true);
        addToast(data.error || "Login inválido", true);
        return;
      }

      const userSession = { user: data.user, token: data.token, mediaToken: data.mediaToken };

      localStorage.setItem("luna_admin", JSON.stringify(userSession));

      if (remember) {
        localStorage.setItem("saved_email", email);
      } else {
        localStorage.removeItem("saved_email");
      }

      setMustChange(false);
      setNewPassword("");
      setPassword("");
      setSession(userSession);
    } catch (error) {
      addToast("Não foi possível entrar. Confirma que o servidor está ligado.", true);
      console.error(error);
    } finally {
      setLoginLoading(false);
    }
  }

  function logout() {
    localStorage.removeItem("luna_admin");
    setSession(null);
    setSelectedConversation(null);
  }

  useEffect(() => {
    if (!session) return;

    loadConversations({ silent: true });
    loadAppointments();
    loadAgents();

    socket.connect();

    socket.on("connect", () => {
      setSocketConnected(true);
      socket.emit("panel_online");
    });

    socket.on("disconnect", () => setSocketConnected(false));

    socket.on("new_message", (data) => {
      if (data?.role !== "user") return loadConversations({ silent: true });

      if (interactedRef.current) {
        playBeep();
      }

      const messageText = /^\[Foto\]/.test(data?.content || "") ? "📷 Fotografia" : data?.content || "Nova mensagem recebida";
      addToast(`Nova mensagem: ${data?.phone || "cliente"}`);

      if (
        data?.role === "user" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        new Notification("Novo contacto no WhatsApp", {
          body: messageText
        });
      }

      loadConversations({ silent: true });
    });

    socket.on("delivery_error", () => addToast("A Meta não entregou a última mensagem. Envia outra vez ou escreve em texto.", true));
    socket.on("conversation_updated", () => loadConversations({ silent: true }));
    socket.on("conversation_assigned", () => loadConversations({ silent: true }));
    socket.on("agents_updated", () => loadAgents());
    socket.on("appointment_confirmed", () => {
      loadAppointments();
      loadConversations({ silent: true });
    });

    socket.on("typing", (data) => {
      setTypingUsers((prev) => ({ ...prev, [data.phone]: data.typing }));
    });

    socket.on("online_users", (users) => setOnlineUsers(users || {}));

    socket.on("online_agents", (users) => {
      setOnlineAgents(users || {});
      loadAgents();
    });

    socket.on("conversation_summary", () => loadConversations({ silent: true }));
    socket.on("ai_suggestion", () => loadConversations({ silent: true }));

    const fallback = setInterval(() => {
      if (!socket.connected) {
        loadConversations({ silent: true });
        loadAppointments();
        loadAgents();
      }
    }, 8000);

    return () => {
      clearInterval(fallback);
      socket.off("connect");
      socket.off("disconnect");
      socket.off("new_message");
      socket.off("conversation_updated");
      socket.off("conversation_assigned");
      socket.off("agents_updated");
      socket.off("appointment_confirmed");
      socket.off("typing");
      socket.off("online_users");
      socket.off("online_agents");
      socket.off("conversation_summary");
      socket.disconnect();
      socket.off("ai_suggestion");
    };
  }, [session]);

  if (!session) {
    return (
      <div className="entrada min-h-screen text-white flex items-center justify-center p-4 md:p-8">
        <ToastArea toasts={toasts} />
        <div className="relative z-10 w-full max-w-6xl grid gap-8 lg:grid-cols-[1fr_380px] items-center">
        <Apresentacao />
        <form
          id="entrar"
          onSubmit={login}
          className="bg-[var(--card)] p-8 rounded-3xl w-full max-w-sm border border-zinc-800 shadow-2xl"
        >
          <h2 className="titulo text-3xl font-black mb-2 text-center">
            Entrar
          </h2>

          <p className="text-zinc-400 text-sm mb-6 text-center">Entra com a conta da tua empresa</p>

          <input
            className="w-full bg-zinc-900 border border-zinc-800 p-3 rounded-xl mb-3 outline-none"
            placeholder="Email"
            type="email" name="email" aria-label="Email" autoComplete="username" spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <input
            className="w-full bg-zinc-900 border border-zinc-800 p-3 rounded-xl mb-4 outline-none"
            placeholder="Palavra-passe" name="password" aria-label="Palavra-passe" autoComplete="current-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <label className="flex items-center gap-2 mb-2 py-3 text-sm text-zinc-400">
            <input
              type="checkbox"
              className="w-6 h-6"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            Lembrar o email
          </label>

          {mustChange && (
            <input
              type="password"
              aria-label="Nova palavra-passe"
              placeholder="Nova palavra-passe (mínimo 8 caracteres)"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full mb-3 bg-[var(--bg)] border border-white/10 rounded-xl p-3"
            />
          )}

          <button
            disabled={loginLoading}
            className="entrar w-full p-3 rounded-xl font-bold disabled:opacity-50"
          >
            {loginLoading ? "A entrar…" : "Entrar"}
          </button>
        </form>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen text-white p-4"
      onClick={() => {
        interactedRef.current = true;
      }}
    >
      <ToastArea toasts={toasts} />

      <div className="max-w-[1900px] mx-auto">
        <header className="topo">
          <div className="flex items-center gap-3 min-w-0 flex-1 md:flex-none">
            <div aria-hidden="true" className="marca">{(currentUser?.company || "Luna Studio").charAt(0)}</div>
            <div className="min-w-0">
              <h1 className="titulo text-lg md:text-2xl font-black leading-tight line-clamp-2">
                {currentUser?.company || "Luna Studio"}
              </h1>
              <p className="flex items-center gap-2 text-xs text-zinc-400 mt-0.5 min-w-0">
                <span aria-hidden="true" className={`shrink-0 w-2 h-2 rounded-full ${socketConnected ? "bg-green-400 pulsa" : "bg-red-400"}`} />
                <span className="shrink-0">{socketConnected ? "Em tempo real" : "A ligar de novo"}</span>
                <span className="hidden md:inline truncate" title={currentUser?.email}>· {currentUser?.name}</span>
              </p>
            </div>
          </div>

          <nav className="abas fixed bottom-0 inset-x-0 z-30 flex gap-1 p-1.5 pb-[calc(env(safe-area-inset-bottom)+6px)] bg-[var(--card)] border-t border-zinc-800 md:static md:z-auto md:flex-wrap" aria-label="Secções">
          {[["conversas", "Conversas"], ["agenda", "Agenda"], ...(isAdmin(currentUser) ? [["definicoes", "A minha empresa"], ["teste", "Experimentar"]] : []), ...(currentUser?.owner ? [["clientes", "Empresas"]] : [])].map(([id, label]) => (
            <button
              key={id}
              onClick={() => { setView(id); window.scrollTo(0, 0); if (id === "definicoes") setAbriuEmpresa(true); }}
              aria-current={view === id ? "page" : undefined}
              className={`aba flex-1 min-w-0 md:flex-none flex items-center justify-center gap-2 rounded-xl px-1 md:px-4 py-2 text-xs md:text-sm border ${view === id ? "border-purple-500 font-bold" : "border-transparent text-zinc-400"}`}
            >
              <svg aria-hidden="true" className="hidden lg:block shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={ICONES[id]} /></svg>
              <span className="md:hidden">{{ definicoes: "Empresa", teste: "Testar", clientes: "Clientes" }[id] || label}</span>
              <span className="hidden md:inline">{label}</span>
            </button>
          ))}
          </nav>

          <div className="flex gap-2 items-center shrink-0">
            <Aparencia />
            <button
              onClick={() => window.confirm("Queres mesmo sair?") && logout()}
              className="bg-red-500/10 border border-red-500/40 text-red-400 px-4 py-2 rounded-xl text-sm"
            >
              Sair
            </button>
          </div>
        </header>

        {view === "agenda" && (
          <div className="space-y-4 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-4 lg:items-start">
            <Agenda api={authFetch} baseUrl={API_URL} appointments={appointments} onEdit={setEditing} admin={isAdmin(currentUser)} />
            <Appointments appointments={visibleAppointments} onEdit={setEditing} />
          </div>
        )}
        {/* Depois de aberta fica escondida: mudar de separador não apaga o que ainda não foi guardado. */}
        {(view === "definicoes" || abriuEmpresa) && (
          <div hidden={view !== "definicoes"}>
            <Definicoes api={authFetch} baseUrl={API_URL} onSaved={() => addToast("Dados guardados")} />
          </div>
        )}
        {view === "teste" && <Experimentar api={authFetch} baseUrl={API_URL} />}
        {view === "clientes" && currentUser?.owner && <Clientes api={authFetch} baseUrl={API_URL} />}
        {editing && (
          <EditarMarcacao
            api={authFetch}
            baseUrl={API_URL}
            marcacao={editing}
            appointments={appointments}
            onClose={() => setEditing(null)}
            onDone={(message) => {
              setEditing(null);
              addToast(message);
            }}
          />
        )}
        {confirming && (
          <ConfirmarMarcacao
            api={authFetch}
            baseUrl={API_URL}
            conversation={confirming}
            appointments={appointments}
            onClose={() => setConfirming(null)}
            onDone={(message) => {
              setConfirming(null);
              addToast(message);
              loadAppointments();
              loadConversations({ silent: true });
            }}
          />
        )}

        <div hidden={view !== "conversas"}>

        <div className="procura mb-4">
          <svg aria-hidden="true" className="shrink-0 text-zinc-400" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input
            type="search"
            aria-label="Procurar nome ou mensagem"
            placeholder="Procurar nome ou mensagem…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1 min-w-0 bg-transparent border-0 py-3 text-sm outline-none"
          />
          <p className="shrink-0 hidden sm:flex items-center gap-2 text-xs text-zinc-400">
            Contactos ativos <strong className="contagem">{activeLeads}</strong>
          </p>
        </div>

        <DragDropContext onDragEnd={handleDragEnd}>
          <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_460px] gap-5 mb-5">
            <div className="min-w-0">
            <div className="grid grid-cols-6 gap-2 mb-3 md:hidden [&>*]:col-span-2 [&>*:nth-child(n+4)]:col-span-3" role="group" aria-label="Estado dos contactos">
              {STATUS_OPTIONS.map((status) => (
                <button
                  key={status}
                  onClick={() => setEstadoMovel(status)}
                  aria-pressed={estadoVisivel === status}
                  className={`rounded-xl border px-1 py-1.5 text-xs leading-tight ${estadoVisivel === status ? "border-purple-500 bg-purple-500/20 font-bold" : "border-zinc-800 text-zinc-400"}`}
                >
                  <span className="block text-base font-black">{visibleConversations.filter((item) => (item.status || "Novo Lead") === status).length}</span>
                  {statusLabel(status)}
                </button>
              ))}
            </div>
            <div className="flex gap-4 md:overflow-x-auto pb-2">
              {STATUS_OPTIONS.map((status) => (
                <Column
                  key={status}
                  status={status}
                  conversations={visibleConversations}
                  search={search}
                  selectedConversation={activeConversation}
                  setSelectedConversation={setSelectedConversation}
                  typingUsers={typingUsers}
                  updateStatus={updateStatus}
                  toggleIA={toggleIA}
                  followUp={followUp}
                  generateSuggestion={generateSuggestion}
                  confirmAppointment={confirmAppointment}
                  socket={socket}
                  noTelemovel={estadoVisivel === status}
                />
              ))}
            </div>
            </div>

            <LeadPanel
              addToast={addToast}
              conversation={activeConversation}
              currentUser={currentUser}
              typingUsers={typingUsers}
              onlineUsers={onlineUsers}
              agents={agents}
              onlineAgents={onlineAgents}
              updateStatus={updateStatus}
              toggleIA={toggleIA}
              updateDetails={updateDetails}
              updateTags={updateTags}
              assignAgent={assignAgent}
              autoAssignAgent={autoAssignAgent}
              confirmAppointment={confirmAppointment}
              sendManualMessage={sendManualMessage}
              replyMessage={replyMessage}
              setReplyMessage={setReplyMessage}
              followUp={followUp}
              generateSuggestion={generateSuggestion}
              markAsRead={markAsRead}
              closePanel={() => setSelectedConversation(null)}
            />
          </div>
        </DragDropContext>


        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
          <FinanceCard title="Faturação" value={formatMoney(totalRevenue)} subtitle="Total confirmado" />
          <FinanceCard title="Marcações" value={visibleAppointments.length} subtitle="Confirmadas" />
          <FinanceCard title="Valor médio" value={formatMoney(averageTicket)} subtitle="Média por marcação" />
          <FinanceCard title="Fechados" value={closedLeads} subtitle="Contactos ganhos" />
        </div>

        <div className="mb-5 hidden md:block">
          <div className="entra bg-[var(--card)] border border-zinc-800 rounded-2xl p-4">
            <h2 className="font-bold">Onde estão os teus contactos</h2>
            <p className="text-xs text-zinc-400 mb-4">{visibleConversations.length} no total</p>
            <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {statusData.map((item) => {
                const parte = Math.round((item.total / Math.max(1, visibleConversations.length)) * 100);
                return (
                  <li key={item.name} className="flex flex-col items-center text-center gap-2 rounded-2xl bg-[var(--card2)] border border-white/10 p-4">
                    <span className="anel" style={{ "--parte": `${parte}%` }}>
                      <strong className="text-2xl">{item.total}</strong>
                    </span>
                    <span className="text-sm font-bold">{item.name}</span>
                    <span className="text-xs text-zinc-400">{parte}% dos contactos</span>
                  </li>
                );
              })}
            </ul>
          </div>

        </div>

        </div>
      </div>
    </div>
  );
}

function Column({
  status,
  conversations,
  search,
  selectedConversation,
  setSelectedConversation,
  typingUsers,
  updateStatus,
  toggleIA,
  followUp,
  generateSuggestion,
  confirmAppointment,
  socket,
  noTelemovel
}) {
  const filtered = conversations
    .filter((item) => (item.status || "Novo Lead") === status)
    .filter((item) => {
      const semAcentos = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const searchText = semAcentos(search.trim());
      if (!searchText) return true;

      const values = [
        item.phone,
        item.customer_name,
        item.profile_name,
        item.notes,
        item.summary,
        item.assigned_to,
        item.assigned_to_email,
        getLastMessage(item)
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return semAcentos(values).includes(searchText);
    })
    .reverse();

  return (
    <Droppable droppableId={status}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.droppableProps}
          className={`coluna w-full md:shrink-0 md:w-[260px] lg:w-auto lg:flex-1 lg:min-w-0 border rounded-2xl overflow-hidden flex-col ${noTelemovel ? "flex" : "hidden md:flex"} ${
            snapshot.isDraggingOver ? "border-purple-500 bg-purple-500/10" : "border-zinc-800"
          }`}
        >
          <div className="flex justify-between items-center px-3 py-2.5 border-b border-white/10">
            <h2 className="font-bold text-sm flex items-center gap-2"><span aria-hidden="true" className="ponto" />{statusLabel(status)}</h2>
            <span className="bg-white/10 px-2 py-1 rounded-lg text-xs">{filtered.length}</span>
          </div>

          <div className="lista min-h-[120px] max-h-[60vh] md:h-[max(520px,65vh)] overflow-y-auto p-2 space-y-2">
            {filtered.map((conversation, index) => {
              const isSelected = selectedConversation?.phone === conversation.phone;

              return (
                <Draggable key={conversation.phone} draggableId={conversation.phone} index={index}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.draggableProps}
                      onClick={() => {
                        setSelectedConversation(conversation);
                        socket.emit("lead_opened", { phone: conversation.phone });
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter" && e.target.hasAttribute("data-rfd-drag-handle-draggable-id")) e.currentTarget.click(); }}
                      className={`cartao border rounded-xl p-2.5 cursor-pointer ${
                        isSelected ? "border-purple-500 ring-2 ring-purple-500/40" : "border-white/10"
                      } ${snapshot.isDragging ? "ring-2 ring-purple-500 scale-[1.02]" : ""}`}
                    >
                      <div
                        {...provided.dragHandleProps}
                        className="flex items-center justify-between mb-2 cursor-grab active:cursor-grabbing"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar conversation={conversation} />

                          <div className="min-w-0">
                            <p className="font-bold text-sm truncate">{getLeadName(conversation)}</p>
                            <p className="text-xs text-zinc-400 truncate">{conversation.phone}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {typingUsers[conversation.phone] && (
                            <span className="text-xs text-green-400 animate-pulse">a escrever</span>
                          )}

                          {conversation.unread_count > 0 && (
                            <span className="bg-purple-500/20 text-purple-300 text-xs px-2 py-1 rounded-lg">
                              {conversation.unread_count}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mb-2">
                        <p className="text-xs truncate">{getLastMessage(conversation)}</p>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className="text-xs text-zinc-400">{getLastMessageTime(conversation)}</span>
                          <BotaoIA conversation={conversation} onToggle={toggleIA} />
                        </div>
                      </div>

                      {conversation.summary && (
                        <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl p-2 mb-3">
                          <p className="text-xs text-purple-300">Resumo da conversa</p>
                          <p className="text-xs text-zinc-300 truncate">{conversation.summary}</p>
                        </div>
                      )}

                      {conversation.pedido?.servico && !["Fechado", "Perdido"].includes(status) && (
                        <p className="text-xs font-bold mb-2">Quer: {conversation.pedido.servico} {conversation.pedido.zona}</p>
                      )}

                      {status === "Aguardando Confirmação" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            confirmAppointment(conversation);
                          }}
                          className="w-full mb-2 bg-purple-500 text-[rgb(var(--on-accent))] rounded-lg py-2.5 text-sm font-bold"
                        >
                          Confirmar marcação
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-2 mb-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            followUp(conversation.phone);
                          }}
                          className="bg-purple-500/10 border border-purple-500/20 text-purple-300 rounded-lg py-2 text-xs"
                        >
                          Enviar lembrete
                        </button>

                        <button
                          onClick={() => generateSuggestion(conversation.phone) /* o clique sobe ao cartão e abre a conversa, onde a sugestão aparece */}
                          className="bg-purple-500/10 border border-purple-500/20 text-purple-300 rounded-lg py-2 text-xs"
                        >
                          Sugerir resposta
                        </button>
                      </div>

                      <select
                        aria-label={`Estado de ${conversation.customer_name || conversation.profile_name || conversation.phone}`}
                        className="w-full bg-[var(--bg)] border border-white/10 rounded-lg p-1.5 text-xs"
                        value={conversation.status || "Novo Lead"}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateStatus(conversation.phone, e.target.value)}
                      >
                        {STATUS_OPTIONS.map((item) => (
                          <option key={item} value={item}>
                            {statusLabel(item)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </Draggable>
              );
            })}

            {provided.placeholder}
          </div>
        </div>
      )}
    </Droppable>
  );
}

function LeadPanel({
  addToast,
  conversation,
  currentUser,
  typingUsers,
  onlineUsers,
  agents,
  onlineAgents,
  toggleIA,
  updateDetails,
  updateTags,
  assignAgent,
  autoAssignAgent,
  confirmAppointment,
  sendManualMessage,
  replyMessage,
  setReplyMessage,
  followUp,
  generateSuggestion,
  markAsRead,
  closePanel
}) {
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef(null);
  const historicoRef = useRef(null);

  useEffect(() => {
    const caixa = historicoRef.current;
    if (caixa) caixa.scrollTop = caixa.scrollHeight;
  }, [conversation?.phone, conversation?.history?.length]);
  const audioChunksRef = useRef([]);
  const [segundos, setSegundos] = useState(0);

  function descartar() {
    const recorder = mediaRecorderRef.current;
    if (recorder?.state === "recording") {
      recorder.onstop = () => recorder.stream.getTracks().forEach((track) => track.stop());
      recorder.stop();
    }
    setIsRecording(false);
  }

  // Mudar de cliente ou fechar deita a gravação fora, para nunca ir parar à pessoa errada.
  useEffect(() => descartar, [conversation?.phone]);

  useEffect(() => {
    if (!isRecording) return;
    setSegundos(0);
    const relogio = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(relogio);
  }, [isRecording]);

  if (!conversation) {
    return (
      <div className="bg-[var(--card)] border border-zinc-800 rounded-3xl p-6 min-h-[540px] 2xl:sticky 2xl:top-4 hidden 2xl:flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 rounded-3xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center mx-auto mb-4">
            <span className="text-3xl">✨</span>
          </div>

          <h2 className="font-black text-xl mb-2">Escolhe um contacto</h2>

          <p className="text-sm text-zinc-400 max-w-xs">
            Clica num cartão para ver a conversa e responder.
          </p>
        </div>
      </div>
    );
  }

  const isOnline = Boolean(onlineUsers[conversation.phone]);
  const admin = isAdmin(currentUser);


async function startRecording() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

    // O iPhone não grava em webm, só em mp4.
    const mediaRecorder = new MediaRecorder(stream, {
      mimeType: MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4"
    });

    mediaRecorderRef.current = mediaRecorder;
    audioChunksRef.current = [];

    mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        audioChunksRef.current.push(event.data);
      }
    };

    mediaRecorder.start(1000);
    setIsRecording(true);
  } catch (error) {
    console.error(error);
    addToast("Não foi possível aceder ao microfone", true);
  }
}

async function stopRecording(phone) {
  try {
    const recorder = mediaRecorderRef.current;

    if (!recorder || recorder.state !== "recording") return;
    setIsRecording(false);

    recorder.onstop = async () => {
      // O microfone desliga-se sempre, mesmo que o envio falhe.
      recorder.stream.getTracks().forEach((track) => track.stop());

      const tipo = recorder.mimeType.includes("mp4") ? "audio/mp4" : "audio/webm";
      const audioBlob = new Blob(audioChunksRef.current, { type: tipo });

      if (audioBlob.size < 5000) {
        addToast("Áudio muito curto. Grava durante mais tempo.", true);
        return;
      }

const audioFile = new File([audioBlob], tipo === "audio/mp4" ? "audio.m4a" : "audio.webm", {
  type: tipo
});

      const formData = new FormData();
      formData.append("file", audioFile);
      formData.append("phone", phone);

      const response = await authFetch(`${API_URL}/api/send-media`, {
        method: "POST",
        body: formData
      });

      const data = await response.json();

      if (!response.ok) {
        addToast(data.error || "Erro ao enviar áudio", true);
        return;
      }

      addToast("Áudio enviado");
      audioChunksRef.current = [];
    };

    recorder.stop();
  } catch (error) {
    console.error(error);
    setIsRecording(false);
    addToast("Erro ao gravar áudio", true);
  }
}

async function handleFileUpload(event, phone) {
  try {
    const file = event.target.files?.[0];

    if (!file) return;

    const formData = new FormData();

    formData.append("file", await endireitar(file));
    formData.append("phone", phone);

    const response = await authFetch(`${API_URL}/api/send-media`, {
      method: "POST",
      body: formData
    });

    const contentType = response.headers.get("content-type") || "";
    const data = contentType.includes("application/json")
      ? await response.json()
      : { error: await response.text() };

    if (!response.ok) {
      addToast(data.error || "Não foi possível enviar o ficheiro", true);
      return;
    }

    event.target.value = "";
    addToast("Ficheiro enviado");
  } catch (error) {
    console.error(error);
    addToast("Não foi possível enviar o ficheiro", true);
  }
}

  return (
    <div className="bg-[var(--card)] border border-zinc-800 rounded-3xl overflow-hidden fixed inset-y-0 right-0 z-40 w-full sm:w-[460px] shadow-2xl 2xl:shadow-none 2xl:static 2xl:w-auto 2xl:sticky 2xl:top-4 2xl:h-[calc(100vh-32px)] flex flex-col">
      <div className="p-4 border-b border-white/10 bg-gradient-to-r from-purple-500/10 to-transparent">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar conversation={conversation} />

            <div className="min-w-0">
              <h2 className="font-black text-lg truncate">{getLeadName(conversation)}</h2>
              <p className="text-xs text-zinc-400 truncate">{conversation.phone}</p>

              <div className="flex items-center gap-2 mt-1">
                <span className={`w-2 h-2 rounded-full ${isOnline ? "bg-green-400" : "bg-zinc-500"}`} />
                <span className="text-xs text-zinc-400">
                  {isOnline ? "Online agora" : "Offline"}
                </span>
                <span className="text-xs text-zinc-400">•</span>
                <span className="text-xs text-zinc-400">
                  {formatDateTime(conversation.last_activity)}
                </span>
                <BotaoIA conversation={conversation} onToggle={toggleIA} />
              </div>
            </div>
          </div>

          <button
            onClick={closePanel}
            className="bg-white/10 hover:bg-white/20 text-zinc-300 rounded-xl px-3 py-2 text-xs"
          >
            Fechar
          </button>
        </div>

      </div>

      <div className="flex-1 min-h-0 flex flex-col gap-2 p-3">
        {(conversation.status || "").includes("Aguardando") && (
          <button
            onClick={() => confirmAppointment(conversation)}
            className="shrink-0 w-full bg-purple-500 text-[rgb(var(--on-accent))] rounded-xl py-2.5 text-sm font-bold"
          >
            Confirmar marcação
          </button>
        )}

        <details key={conversation.phone} className="shrink-0 bg-[var(--bg)] border border-white/10 rounded-xl">
          <summary className="cursor-pointer px-3 py-2.5 text-xs font-bold">Dados do contacto</summary>
          <div className="max-h-[45vh] overflow-y-auto px-3 pb-1">
        <div className={`grid ${admin && agents.length > 1 ? "grid-cols-3" : "grid-cols-2"} gap-2 mb-3`}>
          <button
            onClick={() => followUp(conversation.phone)}
            className="bg-purple-500/10 border border-purple-500/20 text-purple-300 rounded-xl py-2 text-xs"
          >
            Enviar lembrete
          </button>

          <button
            onClick={() => generateSuggestion(conversation.phone)}
            className="bg-purple-500/10 border border-purple-500/20 text-purple-300 rounded-xl py-2 text-xs"
          >
            Sugerir resposta
          </button>

          {admin && agents.length > 1 && (
            <button
              onClick={() => autoAssignAgent(conversation.phone)}
              className="bg-purple-500/10 border border-purple-500/20 text-purple-300 rounded-xl py-2 text-xs"
            >
              Distribuir
            </button>
          )}
        </div>
        {agents.length > 1 && (
        <div className="bg-[var(--bg)] border border-white/10 rounded-2xl p-3 mb-3">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-zinc-400">Atendente responsável</p>
            {!admin && <span className="text-xs text-zinc-400">Só o admin altera</span>}
          </div>

          {admin ? (
            <select
              className="w-full bg-[var(--card)] border border-white/10 rounded-xl p-3 text-xs"
              value={conversation.assigned_to_email || ""}
              onChange={(e) => assignAgent(conversation.phone, e.target.value)}
            >
              <option value="">Escolher atendente</option>
              {agents.map((agent) => {
                const online = isAgentOnline(agent, onlineAgents);

                return (
                  <option key={agent.email || agent.name} value={agent.email}>
                    {agent.name} {online ? "• online" : "• offline"}
                  </option>
                );
              })}
            </select>
          ) : (
            <div className="bg-[var(--card)] border border-white/10 rounded-xl p-3 text-xs text-blue-300">
              {conversation.assigned_to || currentUser?.name || "Atendente"}
            </div>
          )}

          <p className="text-xs text-zinc-400 mt-2">
            Atual: {conversation.assigned_to || "Admin"}
          </p>
        </div>
        )}

        {conversation.summary && (
          <div className="bg-purple-500/10 border border-purple-500/20 rounded-2xl p-3 mb-3">
            <p className="text-xs text-purple-300 mb-1">Resumo da conversa</p>
            <p className="text-xs text-zinc-300 leading-relaxed">{conversation.summary}</p>
          </div>
        )}

        <div className="bg-[var(--bg)] border border-white/10 rounded-2xl p-3 mb-3">
          <p className="text-xs text-zinc-400 mb-2">Dados do contacto</p>

          <input
            className="w-full bg-[var(--card)] border border-white/10 rounded-xl p-2 mb-2 text-xs"
            placeholder="Nome" aria-label="Nome"
            defaultValue={conversation.customer_name || ""}
            onBlur={(e) =>
              updateDetails(conversation.phone, e.target.value, conversation.notes || "")
            }
          />

          <textarea
            className="w-full bg-[var(--card)] border border-white/10 rounded-xl p-2 mb-2 text-xs h-20"
            placeholder="Observações" aria-label="Observações"
            defaultValue={conversation.notes || ""}
            onBlur={(e) =>
              updateDetails(conversation.phone, conversation.customer_name || "", e.target.value)
            }
          />

          <input
            className="w-full bg-[var(--card)] border border-white/10 rounded-xl p-2 text-xs"
            placeholder="Etiquetas" aria-label="Etiquetas"
            defaultValue={conversation.tags || ""}
            onBlur={(e) => updateTags(conversation.phone, e.target.value)}
          />
        </div>

          </div>
        </details>

        <div
          className="relative flex-1 min-h-0 flex flex-col bg-[var(--bg)] border border-white/10 rounded-2xl p-3"
          onClick={() => markAsRead(conversation.phone)}
        >
          {typingUsers[conversation.phone] && (
            <p className="text-xs text-green-400 italic animate-pulse mb-2">a escrever…</p>
          )}

          {/* "relative": sem ele, o texto escondido das bolhas (sr-only) estica o painel inteiro. */}
          <div ref={historicoRef} className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1">
            {conversation.history?.length ? (
              conversation.history.map((msg, index) => <MessageBubble key={index} msg={msg} />)
            ) : (
              <p className="text-xs text-zinc-400">Nenhuma mensagem ainda.</p>
            )}
          </div>
        </div>

        <div className="shrink-0 max-h-[25vh] overflow-y-auto empty:hidden">
        {conversation.ai_suggestion && (
          <div className="bg-blue-500/10 border border-blue-500/20 rounded-2xl p-3 mb-3">
            <p className="text-xs text-blue-300 mb-1">Sugestão de resposta</p>
            <p className="text-xs text-zinc-300 leading-relaxed">{conversation.ai_suggestion}</p>

            <button
              onClick={() =>
                setReplyMessage((prev) => ({
                  ...prev,
                  [conversation.phone]: conversation.ai_suggestion
                }))
              }
              className="mt-3 bg-blue-500/20 text-blue-300 rounded-xl px-3 py-2 text-xs"
            >
              Usar sugestão
            </button>
          </div>
        )}

        </div>
      </div>

      <div className="p-2 md:p-3 border-t border-white/10 bg-[var(--bg)] flex items-center gap-1.5">
        {isRecording ? (
          <>
            <button type="button" onClick={descartar} aria-label="Apagar a gravação" className="shrink-0 w-11 h-11 rounded-full text-zinc-400">
              <svg aria-hidden="true" className="mx-auto" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
            </button>
            <p role="status" className="flex-1 flex items-center justify-center gap-2 text-sm">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              A gravar <span className="tabular-nums">{mmss(segundos)}</span>
            </p>
            <button type="button" onClick={() => stopRecording(conversation.phone)} aria-label="Enviar o áudio" className="shrink-0 w-11 h-11 rounded-full bg-purple-500 text-[rgb(var(--on-accent))]">
              <svg aria-hidden="true" className="mx-auto" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
          </>
        ) : (
          <>
        <label title="Escolher ficheiro" className="shrink-0 w-11 h-11 grid place-items-center cursor-pointer rounded-xl border border-white/10">
          <svg aria-hidden="true" className="mx-auto" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5 12.5 20a5 5 0 0 1-7-7L14 4.5a3.3 3.3 0 0 1 4.700 4.700L10.200 17.700a1.700 1.700 0 0 1-2.400-2.400L15.500 7.600" /></svg>
          <input
            type="file"
            aria-label="Escolher ficheiro"
            className="sr-only"
            onChange={(event) => handleFileUpload(event, conversation.phone)}
          />
        </label>

            <input
              className="flex-1 min-w-0 h-11 bg-[var(--card)] border border-white/10 rounded-full px-4 text-xs"
              aria-label="Resposta por WhatsApp"
              placeholder="Mensagem…"
              enterKeyHint="send"
              value={replyMessage[conversation.phone] || ""}
              onChange={(e) => setReplyMessage((prev) => ({ ...prev, [conversation.phone]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") sendManualMessage(conversation.phone);
              }}
            />

            {/* Sem texto grava áudio; com texto envia. */}
            <button
              type="button"
              onClick={() => (replyMessage[conversation.phone]?.trim() ? sendManualMessage(conversation.phone) : startRecording())}
              aria-label={replyMessage[conversation.phone]?.trim() ? "Enviar mensagem" : "Gravar áudio"}
              className="shrink-0 w-11 h-11 rounded-full bg-purple-500 text-[rgb(var(--on-accent))]"
            >
              {replyMessage[conversation.phone]?.trim() ? (<svg aria-hidden="true" className="mx-auto" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>) : (<svg aria-hidden="true" className="mx-auto" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>)}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function LeitorAudio({ src, hora }) {
  const audio = useRef(null);
  const [tocar, setTocar] = useState(false);
  const [agora, setAgora] = useState(0);
  const [total, setTotal] = useState(0);
  const [falhou, setFalhou] = useState(false);
  const medir = (e) => Number.isFinite(e.target.duration) && setTotal(e.target.duration);

  if (falhou) return <p className="text-zinc-400 italic">Áudio indisponível</p>;

  return (
    <div className="flex items-center gap-2 w-[170px] max-w-full">
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onLoadedMetadata={medir}
        onDurationChange={medir}
        onTimeUpdate={(e) => setAgora(e.target.currentTime)}
        onPlay={() => setTocar(true)}
        onPause={() => setTocar(false)}
        onEnded={() => setAgora(0)}
        onError={() => setFalhou(true)}
      />
      <button
        type="button"
        aria-label={tocar ? "Pausar áudio" : "Ouvir áudio"}
        onClick={() => (tocar ? audio.current.pause() : audio.current.play().catch(() => setFalhou(true)))}
        className="botao-audio relative after:absolute after:-inset-2 after:content-[''] shrink-0 w-7 h-7 rounded-full bg-purple-500 text-[rgb(var(--on-accent))]"
      >
        <svg aria-hidden="true" className="mx-auto" width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
          {tocar ? <path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /> : <path d="M8 5v14l11-7z" />}
        </svg>
      </button>
      <div className="flex-1 min-w-0">
      <input
        type="range"
        aria-label="Posição no áudio"
        min="0"
        max={total || 1}
        step="0.1"
        value={Math.min(agora, total || 1)}
        onChange={(e) => {
          audio.current.currentTime = Number(e.target.value);
          setAgora(Number(e.target.value));
        }}
        className="barra-audio block w-full"
        style={{ "--p": `${(Math.min(agora, total || 1) / (total || 1)) * 100}%` }}
      />
      <div className="flex justify-between text-xs leading-none text-zinc-400 tabular-nums">
        <span>{mmss(agora || total)}</span>
        <span>{hora}</span>
      </div>
      </div>
    </div>
  );
}

function MessageBubble({ msg }) {
  const isClient = msg.role === "user";
  const temMedia = Boolean(msg.media_url);
  // O nome do ficheiro e as etiquetas não dizem nada a quem lê.
  let texto = String(msg.content || "").replace(/^\[(Áudio|Foto)\]\s*/, "");
  if (temMedia && /^Arquivo enviado:/.test(texto)) texto = "";
  // A descrição da fotografia serve à IA; aqui vê-se a fotografia e a legenda do cliente.
  if (temMedia && /^\[Foto\]/.test(msg.content || "")) texto = String(msg.content).split("\nLegenda: ")[1] || "";

  return (
    <div className={`flex ${isClient ? "justify-start" : "justify-end"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm border ${
          isClient ? "bg-zinc-800 border-zinc-700 rounded-bl-md" : "bg-purple-500/15 border-purple-500/30 rounded-br-md"
        }`}
      >
        <span className="sr-only">{isClient ? "Cliente:" : "Nós:"}</span>

        {msg.type === "image" && temMedia && (
          <img src={mediaUrl(msg.media_url)} className="mb-1 rounded-xl max-h-64" alt={isClient ? "Fotografia do cliente" : "Fotografia enviada"} />
        )}

        {msg.type === "audio" && temMedia && <LeitorAudio src={mediaUrl(msg.media_url)} hora={formatTime(msg.created_at)} />}

        {msg.type === "document" && temMedia && (
          <a href={mediaUrl(msg.media_url)} target="_blank" rel="noreferrer" className="underline block">
            Abrir documento
          </a>
        )}

        {/* A transcrição serve à IA; aqui ouve-se o áudio. */}
        {texto && !(msg.type === "audio" && temMedia) && <p className="break-words">{texto}</p>}

        {!(msg.type === "audio" && temMedia) && <span className="block text-right text-xs text-zinc-400 mt-0.5">{formatTime(msg.created_at)}</span>}
      </div>
    </div>
  );
}

function FinanceCard({ title, value, subtitle }) {
  return (
    <div className="bg-[var(--card)] border border-zinc-800 rounded-2xl p-4 shadow-xl">
      <p className="text-xs text-zinc-400">{title}</p>
      <p className="text-3xl font-black mt-2 text-purple-300">{value}</p>
      <p className="text-xs text-zinc-400 mt-2">{subtitle}</p>
    </div>
  );
}

function Appointments({ appointments, onEdit }) {
  const [antigas, setAntigas] = useState(false);
  const hoje = new Date().toLocaleDateString("sv-SE");
  const amanha = new Date(Date.now() + 86400000).toLocaleDateString("sv-SE");
  const diaDe = (a) => String(a.appointment_date).slice(0, 10);
  const passadas = appointments.filter((a) => diaDe(a) < hoje).length;
  const dias = new Map();
  for (const a of [...appointments].sort((x, y) => String(x.appointment_date).localeCompare(String(y.appointment_date)))) {
    if (!antigas && diaDe(a) < hoje) continue;
    dias.set(diaDe(a), [...(dias.get(diaDe(a)) || []), a]);
  }
  const titulo = (dia) => {
    if (dia === hoje) return "Hoje";
    if (dia === amanha) return "Amanhã";
    const d = new Date(`${dia}T12:00:00`);
    return Number.isNaN(d.getTime()) ? dia : d.toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long" });
  };

  return (
    <div className="bg-[var(--card)] border border-zinc-800 rounded-2xl p-4">
      <div className="flex justify-between items-center mb-3">
        <h2 className="font-bold">{antigas ? "Todas as marcações" : "Próximas marcações"}</h2>
        <span className="contagem">{appointments.length - (antigas ? 0 : passadas)}</span>
      </div>
      {dias.size === 0 && <p className="text-sm text-zinc-400">Ainda não há marcações a partir de hoje.</p>}
      {[...dias].map(([dia, lista]) => (
        <section key={dia} className="mb-4 last:mb-0">
          <h3 className="text-sm font-bold text-zinc-400 mb-2 first-letter:uppercase">{titulo(dia)}</h3>
          <ul className="space-y-2">
            {lista.map((item) => (
              <li key={item.id} className="bloco flex-wrap">
                <strong className="tabular-nums text-base">{String(item.appointment_date).slice(11, 16) || formatSlot(item.appointment_date)}</strong>
                <div className="flex-1 min-w-[10rem]">
                  <p className="font-bold break-words">{item.customer_name || "Cliente"}</p>
                  <p className="text-xs text-zinc-400">{item.professional ? `${item.professional} · ` : ""}{item.service}{/^\d{9,}$/.test(item.phone) && <> · <a className="underline inline-block py-1" href={`tel:+${item.phone.length === 9 ? "351" : ""}${item.phone}`}>{item.phone}</a></>}</p>
                </div>
                <div className="ml-auto flex items-center gap-3">
                  {Number(item.price) > 0 && <p className="text-sm text-green-400 font-bold whitespace-nowrap">{formatMoney(item.price)}</p>}
                  <button type="button" className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs" aria-label={`Editar a marcação de ${item.customer_name || "cliente"}`} onClick={() => onEdit(item)}>Editar</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {passadas > 0 && (
        <button type="button" className="mt-3 rounded-lg border border-white/10 px-3 py-2 text-xs" onClick={() => setAntigas(!antigas)}>
          {antigas ? "Esconder anteriores" : `Ver anteriores (${passadas})`}
        </button>
      )}
    </div>
  );
}

// O que um visitante precisa de ver em cinco segundos: o problema resolvido e um exemplo.
// Conversas inventadas, só para o visitante ver o seu ramo sem precisar de conta.
const EXEMPLOS = {
  Barbearia: ["Olá! Quanto é um corte? Têm vaga amanhã às 15h?", "Olá! O corte são 14 €. Amanhã às 15h há vaga, fica anotado e já confirmo 😊"],
  Tatuagem: ["Boa tarde, quero uma tatuagem pequena no pulso. Sexta às 11h dá?", "Boa tarde! Sexta às 11h há vaga, fica anotado. O valor confirmo com a equipa 😊"],
  "Estética": ["Olá, queria fazer as unhas em gel no sábado às 10h.", "Olá! Unhas em gel são 25 €. Sábado às 10h há vaga, fica anotado e já confirmo 😊"]
};

function Apresentacao() {
  const [ramo, setRamo] = useState("Barbearia");
  return (
    <main className="min-w-0">
      <div className="flex items-center justify-between gap-3 mb-6">
        <p className="flex items-center gap-3 font-black text-xl"><span aria-hidden="true" className="marca">L</span> Luna</p>
        <a href="#entrar" className="lg:hidden rounded-xl border border-white/10 px-4 py-2.5 text-sm">Já tenho conta</a>
      </div>
      <h1 className="titulo text-4xl md:text-5xl font-black leading-tight text-balance">Tu trabalhas. A Luna responde no WhatsApp.</h1>
      <p className="mt-4 text-base md:text-lg text-zinc-400 max-w-xl">A assistente para barbearias, estúdios de tatuagem, salões e clínicas de estética: responde aos clientes, anota o dia e a hora que pedem e tu confirmas com um toque.</p>

      <p className="mt-5 text-base"><strong className="text-2xl">49 € por mês</strong> <span className="text-zinc-400">por empresa · 39,99 € nos primeiros 3 meses</span></p>
      <p className="mt-1 text-sm font-bold">7 dias grátis · instalação incluída · sem fidelização, cancelas quando quiseres</p>
      <p className="mt-2 text-sm text-zinc-400 max-w-2xl"><strong className="text-white">O teu número:</strong> o número que ligares à Luna deixa de funcionar na aplicação WhatsApp do telemóvel e as conversas passam a aparecer no painel. Podes usar um número novo só para a Luna.</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <a className="pedir" target="_blank" rel="noopener noreferrer" href="https://wa.me/351926640029?text=Ol%C3%A1!%20Quero%20saber%20mais%20sobre%20a%20Luna.">Quero a Luna: falar no WhatsApp</a>
        <p className="text-sm text-zinc-400">ou <a className="underline inline-block py-1" href="mailto:bruno.coop32@icloud.com?subject=Quero%20a%20Luna">bruno.coop32@icloud.com</a> · <a className="underline inline-block py-1" href="tel:+351926640029">926 640 029</a></p>
      </div>
      <div className="mt-6 grid gap-5 md:grid-cols-2 md:items-center">
        <figure className="telefone">
          <figcaption className="text-xs text-zinc-400 mb-1">Toca no teu ramo e vê um exemplo</figcaption>
          <div className="grid grid-cols-3 gap-1.5 mb-1">
            {Object.keys(EXEMPLOS).map((nome) => (
              <button type="button" key={nome} aria-pressed={nome === ramo} onClick={() => setRamo(nome)} className="hora text-xs">{nome}</button>
            ))}
          </div>
          <div key={ramo} className="flex flex-col gap-2 min-h-[230px]" aria-live="polite">
            <p className="fala fala-cliente">{EXEMPLOS[ramo][0]}</p>
            <p className="fala fala-luna">{EXEMPLOS[ramo][1]}</p>
            <p className="fala fala-cliente">Perfeito, obrigado!</p>
            <p className="fala fala-aviso">📅 O pedido aparece na tua agenda para confirmares</p>
          </div>
        </figure>
        <ul className="space-y-3 text-sm md:text-base">
          {[["💬", "Responde a qualquer hora", "Texto, áudios e fotografias."], ["📅", "Agenda arrumada", "Uma agenda por pessoa ou sala: vês quem vem hoje e fechas o almoço."], ["✋", "Tu mandas", "Podes responder tu ou desligar a IA em cada conversa."]].map(([icone, titulo, texto]) => (
            <li key={titulo} className="flex gap-3">
              <span aria-hidden="true" className="text-2xl">{icone}</span>
              <p><strong className="block">{titulo}</strong><span className="text-zinc-400">{texto}</span></p>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-5 text-sm text-zinc-400 max-w-2xl"><strong className="text-white">Os teus dados:</strong> cada empresa só vê os seus próprios clientes e as palavras-passe são guardadas cifradas. Para responder, as mensagens passam pelo WhatsApp e por um serviço de inteligência artificial. <a className="underline inline-block py-1" href="/privacidade">Privacidade e termos</a></p>
    </main>
  );
}

function ToastArea({ toasts }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-20 right-4 z-[60] space-y-3 max-w-[min(360px,calc(100vw-2rem))]">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`entra-lado bg-[var(--card)] border ${toast.erro ? "border-red-500" : "border-zinc-700"} rounded-2xl px-5 py-4 shadow-2xl`}
        >
          {toast.erro && <p className="font-bold text-sm">Não deu</p>}
          <p className="text-zinc-300 text-sm">{toast.message}</p>
        </div>
      ))}
    </div>
  );
}

export default App;
