// Hook: ¿el usuario pidió menos movimiento? Los componentes fx lo usan para
// degradar a estático (glow sí, parpadeo no). Espeja el hook homónimo de
// mikoshi-design. Además del media query del SO, lo fuerza el toggle de efectos
// de la web (`fx off` / botón superior): apagar efectos = misma degradación.
import { useEffect, useState } from "preact/hooks";
import { useFxEnabled } from "./fxPrefs";

const QUERY = "(prefers-reduced-motion: reduce)";

export function useReducedMotion(): boolean {
  const fxOn = useFxEnabled();
  const [reduced, setReduced] = useState(
    () => typeof matchMedia !== "undefined" && matchMedia(QUERY).matches,
  );

  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const mq = matchMedia(QUERY);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Apagar los efectos visuales degrada igual que prefers-reduced-motion.
  return reduced || !fxOn;
}
