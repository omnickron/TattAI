export const PURPOSE_LABELS = {
  FIRST_CONTACT: "Erstkontakt",
  FOLLOW_UP: "Nachfassen",
  REMINDER: "Erinnerung",
  AFTER_CONSULTATION: "Nach dem Termin",
  RECONNECT: "Wieder anschreiben",
  BROADCAST: "Broadcast & Automation",
  CONSENT: "Einverständniserklärung",
} as const;

export const TEMPLATE_STATUS_LABELS = {
  DRAFT: { label: "Entwurf", tone: "gray" },
  PENDING: { label: "in Prüfung bei Meta", tone: "amber" },
  APPROVED: { label: "genehmigt", tone: "green" },
  REJECTED: { label: "abgelehnt", tone: "red" },
  PAUSED: { label: "von Meta pausiert", tone: "red" },
} as const;

export const OUTBOUND_KIND_LABELS = {
  FIRST_CONTACT: "Erstkontakt",
  INTRO_MESSAGE: "Erstnachricht",
  FOLLOW_UP: "Nachfassen",
  REMINDER: "Erinnerung",
  AFTER_CONSULTATION: "Nach dem Termin",
  BROADCAST: "Broadcast",
  AUTOMATION: "Automation",
} as const;

export const AFTER_CONDITION_LABELS = {
  HELD: "nach jeder stattgefundenen Beratung",
  TATTOO_BOOKED: "wenn ein Tattoo gebucht wurde",
  UNDECIDED: "wenn der Kunde noch überlegt",
  NO_TATTOO: "wenn kein Tattoo gebucht wurde",
  NO_SHOW: "bei No-Show",
  SESSION_ATTENDED: "wenn der Kunde zum Tattoo-Termin erschienen ist",
  SESSION_NO_SHOW: "wenn der Kunde nicht zum Tattoo-Termin erschienen ist",
} as const;

/** Conditions that refer to a tattoo session instead of the consultation. */
export const SESSION_CONDITIONS = ["SESSION_ATTENDED", "SESSION_NO_SHOW"] as const;

export const OUTBOUND_STATUS_LABELS = {
  QUEUED: { label: "geplant", tone: "blue" },
  SENT: { label: "gesendet", tone: "green" },
  FAILED: { label: "fehlgeschlagen", tone: "red" },
  CANCELLED: { label: "entfallen", tone: "gray" },
} as const;

export const MESSAGE_STATUS_LABELS: Record<string, string> = {
  sent: "gesendet",
  delivered: "zugestellt",
  read: "gelesen",
  failed: "fehlgeschlagen",
  received: "empfangen",
};
