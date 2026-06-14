// Favicon — el icono del dominio de un enlace (vía DuckDuckGo, sin tracking de
// usuario). Si falla la carga, no renderiza nada (degradación elegante).
import { useState } from "preact/hooks";

export interface FaviconProps {
  domain: string;
  class?: string;
}

export function Favicon({ domain, class: className }: FaviconProps) {
  const [failed, setFailed] = useState(false);
  if (failed || !domain) return null;
  return (
    <img
      class={className}
      src={`https://icons.duckduckgo.com/ip3/${domain}.ico`}
      alt=""
      aria-hidden="true"
      width={16}
      height={16}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
