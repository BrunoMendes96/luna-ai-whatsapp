import { useState } from "react";

// Só dois modos, como nas apps de conversa. As cores estão todas em index.css.
const lerClaro = () => {
  try {
    return JSON.parse(localStorage.getItem("aparencia"))?.fundo === "Branco";
  } catch {
    return false;
  }
};

function aplicar(claro) {
  document.documentElement.toggleAttribute("data-claro", claro);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", claro ? "#f0f2f5" : "#0b141a");
}

aplicar(lerClaro());

export default function Aparencia() {
  const [claro, setClaro] = useState(lerClaro);

  function trocar() {
    setClaro(!claro);
    localStorage.setItem("aparencia", JSON.stringify({ fundo: claro ? "Escuro" : "Branco" }));
    aplicar(!claro);
  }

  return (
    <button
      type="button"
      onClick={trocar}
      aria-label={claro ? "Mudar para modo escuro" : "Mudar para modo claro"}
      title={claro ? "Modo escuro" : "Modo claro"}
      className="w-11 h-11 grid place-items-center border border-white/10 rounded-xl"
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {claro ? (
          <path d="M21 12.800A9 9 0 1 1 11.200 3a7 7 0 0 0 9.800 9.800z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400" />
          </>
        )}
      </svg>
    </button>
  );
}
