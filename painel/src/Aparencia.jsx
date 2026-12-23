import { useEffect, useRef, useState } from "react";

const FUNDOS = {
  "Castanho escuro": ["#14110f", "#1d1916", "#27221d"],
  "Azul escuro": ["#050816", "#0b1023", "#111827"],
  Preto: ["#000000", "#101010", "#1a1a1a"],
  Cinzento: ["#18181b", "#222226", "#2c2c31"],
  Branco: ["#ffffff", "#f6f4f2", "#ece9e6"]
};
const CORES = {
  Castanho: ["139 94 60", "216 185 154"],
  Roxo: ["124 58 237", "196 181 253"],
  "Azul-petróleo": ["13 115 119", "125 211 207"],
  Rosa: ["188 52 108", "246 167 196"],
  Verde: ["77 117 66", "190 214 168"],
  Cinzento: ["95 95 105", "214 214 220"],
  Branco: ["245 245 245", "255 255 255", "17 17 17"],
  Preto: ["17 17 17", "17 17 17", "255 255 255"]
};
// Só combinações que se leem bem: fundo + cor de destaque.
const COMBINACOES = [
  ["Café", "Castanho escuro", "Castanho"],
  ["Meia-noite", "Azul escuro", "Roxo"],
  ["Oceano", "Azul escuro", "Azul-petróleo"],
  ["Rosa noite", "Cinzento", "Rosa"],
  ["Floresta", "Preto", "Verde"],
  ["Claro café", "Branco", "Castanho"],
  ["Claro rosa", "Branco", "Rosa"],
  ["Preto e branco", "Branco", "Preto"]
];

const ler = () => {
  try {
    return JSON.parse(localStorage.getItem("aparencia")) || {};
  } catch {
    return {};
  }
};

// Os dois modos usam as cores de index.css; as combinações mudam-nas por cima.
const MODOS = [
  ["Modo escuro", "Escuro", "#0b141a"],
  ["Modo claro", "Branco", "#ffffff"]
];

const escurecer = (rgb) => rgb?.split(" ").map((v) => Math.round(v * 0.85)).join(" ");

function aplicar({ fundo, cor }) {
  const { style } = document.documentElement;
  const claro = fundo === "Branco";
  const modo = !cor; // Modo claro/escuro (ou nada escolhido): sem cores por cima.
  document.documentElement.toggleAttribute("data-claro", claro);
  const valores = [
    ["--bg", !modo && FUNDOS[fundo]?.[0]], ["--card", !modo && FUNDOS[fundo]?.[1]], ["--card2", !modo && FUNDOS[fundo]?.[2]],
    ["--accent", CORES[cor]?.[0]], ["--accent-soft", !modo && (claro ? escurecer(CORES[cor]?.[0]) : CORES[cor]?.[1])], ["--on-accent", CORES[cor]?.[2]]
  ];
  for (const [nome, valor] of valores) valor ? style.setProperty(nome, valor) : style.removeProperty(nome);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", (!modo && FUNDOS[fundo]?.[0]) || (claro ? "#f0f2f5" : "#0b141a"));
}

aplicar(ler());

export default function Aparencia() {
  const [aberto, setAberto] = useState(false);
  const [escolha, setEscolha] = useState(ler);
  const caixa = useRef(null);

  // Fecha ao tocar fora ou com a tecla Esc.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e) => !caixa.current.contains(e.target) && setAberto(false);
    const esc = (e) => e.key === "Escape" && setAberto(false);
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  function mudar(nova) {
    setEscolha(nova);
    localStorage.setItem("aparencia", JSON.stringify(nova));
    aplicar(nova);
    setAberto(false);
  }

  return (
    <div className="relative" ref={caixa}>
      <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="flex items-center gap-2 border border-white/10 px-4 py-2 rounded-xl text-sm">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
        <span className="sr-only md:not-sr-only">Cores</span>
      </button>
      {aberto && (
        <div className="fixed inset-x-3 top-20 md:absolute md:inset-x-auto md:right-0 md:top-full md:mt-2 md:w-[320px] z-50 bg-[var(--card2)] border border-white/10 rounded-2xl p-3 shadow-xl grid grid-cols-2 gap-2">
          {MODOS.map(([nome, fundo, amostra]) => {
            const ativo = !escolha.cor && (escolha.fundo || "Escuro") === fundo;
            return (
              <button key={nome} type="button" aria-pressed={ativo} onClick={() => mudar({ fundo })}
                className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-sm text-left ${ativo ? "border-purple-500 bg-purple-500/20 font-bold" : "border-white/10"}`}>
                <span aria-hidden="true" className="shrink-0 w-7 h-7 rounded-full border border-white/30" style={{ background: amostra }} />
                {nome}
              </button>
            );
          })}
          <p className="col-span-2 text-xs text-zinc-400 mt-1">Outras cores</p>
          {COMBINACOES.map(([nome, fundo, cor]) => {
            const ativa = escolha.fundo === fundo && escolha.cor === cor;
            return (
              <button key={nome} type="button" aria-pressed={ativa} onClick={() => mudar({ fundo, cor })}
                className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-sm text-left ${ativa ? "border-purple-500 bg-purple-500/20 font-bold" : "border-white/10"}`}>
                <span aria-hidden="true" className="shrink-0 w-7 h-7 rounded-full border border-white/30 grid place-items-center" style={{ background: FUNDOS[fundo][0] }}>
                  <span className="w-3.5 h-3.5 rounded-full" style={{ background: `rgb(${CORES[cor][fundo === "Branco" ? 0 : 1]})` }} />
                </span>
                {nome}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
