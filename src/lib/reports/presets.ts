import { addDays } from "../time";

/** Quick period choices for reports (local dates "YYYY-MM-DD"). */
export function periodPresets(today: string) {
  const [y, m] = today.split("-").map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthStart = `${y}-${pad(m)}-01`;
  const prevMonth = m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
  const quarterStart = `${y}-${pad(Math.floor((m - 1) / 3) * 3 + 1)}-01`;
  return [
    { label: "7 Tage", from: addDays(today, -6), to: today },
    { label: "30 Tage", from: addDays(today, -29), to: today },
    { label: "Dieser Monat", from: monthStart, to: today },
    { label: "Letzter Monat", from: prevMonth, to: addDays(monthStart, -1) },
    { label: "Quartal", from: quarterStart, to: today },
    { label: "Dieses Jahr", from: `${y}-01-01`, to: today },
  ];
}
