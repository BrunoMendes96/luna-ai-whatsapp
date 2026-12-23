import { useState } from "react";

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

const ler = () => {
  try {
    return JSON.parse(localStorage.getItem("aparencia")) || {};
  } catch {
    return {};
  }
};

// Letras e fundo nunca da mesma cor: escolher um ajusta o outro.
function combinar(escolha, patch) {
  const nova = { ...escolha, ...patch };
  if (patch.cor === "Preto") nova.fundo = "Branco";
  else if (patch.cor === "Branco" && nova.fundo === "Branco") nova.fundo = "Preto";
  else if (patch.fundo === "Branco" && nova.cor === "Branco") nova.cor = "Preto";
  else if (patch.fundo && patch.fundo !== "Branco" && nova.cor === "Preto") nova.cor = "Branco";
  return nova;
}

const escurecer = (rgb) => rgb?.split(" ").map((v) => Math.round(v * 0.85)).join(" ");

function aplicar({ fundo, cor }) {
  const { style } = document.documentElement;
  const claro = fundo === "Branco";
  document.documentElement.toggleAttribute("data-claro", claro);
  const valores = [
    ["--bg", FUNDOS[fundo]?.[0]], ["--card", FUNDOS[fundo]?.[1]], ["--card2", FUNDOS[fundo]?.[2]],
    ["--accent", CORES[cor]?.[0]], ["--accent-soft", claro ? escurecer(CORES[cor || "Castanho"]?.[0]) : CORES[cor]?.[1]], ["--on-accent", CORES[cor]?.[2]]
  ];
  for (const [nome, valor] of valores) valor ? style.setProperty(nome, valor) : style.removeProperty(nome);
}

aplicar(ler());

export default function Aparencia() {
  const [aberto, setAberto] = useState(false);
  const [escolha, setEscolha] = useState(ler);

  function mudar(patch) {
    const nova = patch ? combinar(escolha, patch) : {};
    setEscolha(nova);
    localStorage.setItem("aparencia", JSON.stringify(nova));
    aplicar(nova);
  }

  const botao = (ativo) => `flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${ativo ? "border-purple-500 bg-purple-500/20 font-bold" : "border-white/10"}`;
  const bola = (fundo) => <span aria-hidden="true" className="w-4 h-4 rounded-full border border-white/30" style={{ background: fundo }} />;

  return (
    <div className="relative">
      <button type="button" aria-expanded={aberto} onClick={() => setAberto(!aberto)} className="flex items-center gap-2 border border-white/10 px-4 py-2 rounded-xl text-sm">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
        Cores
      </button>
      {aberto && (
        <div className="absolute left-0 lg:left-auto lg:right-0 mt-2 z-50 w-[300px] bg-[var(--card2)] border border-white/10 rounded-2xl p-4 shadow-xl">
          <p className="text-sm font-bold mb-2">Cor do fundo</p>
          <div className="grid grid-cols-2 gap-2 mb-4">
            {Object.entries(FUNDOS).map(([nome, [cor]]) => (
              <button key={nome} type="button" aria-pressed={escolha.fundo === nome} className={botao(escolha.fundo === nome)} onClick={() => mudar({ fundo: nome })}>
                {bola(cor)}{nome}
              </button>
            ))}
          </div>
          <p className="text-sm font-bold mb-2">Cor das letras e botões</p>
          <div className="grid grid-cols-2 gap-2 mb-4">
            {Object.entries(CORES).map(([nome, [, clara]]) => (
              <button key={nome} type="button" aria-pressed={escolha.cor === nome} className={botao(escolha.cor === nome)} onClick={() => mudar({ cor: nome })}>
                {bola(`rgb(${clara})`)}{nome}
              </button>
            ))}
          </div>
          <button type="button" className="text-sm text-zinc-400 underline" onClick={() => mudar()}>Voltar às cores originais</button>
        </div>
      )}
    </div>
  );
}
