/** How a sent voice memo appears in the bot's history: what was said in it. */
export function voiceMemoText(
  memo: { name: string; transcript: string | null },
  status?: string | null,
) {
  // Not delivered: the customer never heard it – the bot must not refer to it
  if (status === "failed")
    return `[Sprachnachricht „${memo.name}“ – NICHT angekommen, der Kunde hat sie nicht bekommen]`;
  return memo.transcript?.trim()
    ? `[Sprachnachricht] ${memo.transcript.trim()}`
    : `[Sprachnachricht „${memo.name}“ – Inhalt unbekannt]`;
}
