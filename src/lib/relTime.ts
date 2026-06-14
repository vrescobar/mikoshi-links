// Fecha relativa en español a partir de un 'YYYY-MM-DD' (UTC). "hoy", "ayer",
// "hace N días/sem/meses/años". La fecha absoluta se muestra en el title (hover).
export function relTime(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const diff = Math.round((todayUtc - d.getTime()) / 86_400_000);
  if (diff <= 0) return "hoy";
  if (diff === 1) return "ayer";
  if (diff < 7) return `hace ${diff} días`;
  if (diff < 30) {
    const w = Math.floor(diff / 7);
    return `hace ${w} sem`;
  }
  if (diff < 365) {
    const m = Math.floor(diff / 30);
    return `hace ${m} ${m > 1 ? "meses" : "mes"}`;
  }
  const y = Math.floor(diff / 365);
  return `hace ${y} ${y > 1 ? "años" : "año"}`;
}
