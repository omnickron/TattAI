import type { StartPage } from "@/generated/prisma/client";

/** Entry point of the app (installed app, after login): forwards to the user's start page. */
export const LAUNCH_PATH = "/launch";

export const START_PAGES: Array<{ value: StartPage; label: string; path: string }> = [
  { value: "OVERVIEW", label: "Übersicht", path: "/" },
  { value: "CALENDAR", label: "Kalender", path: "/calendar" },
];

export function startPath(startPage: StartPage | null | undefined): string {
  return START_PAGES.find((p) => p.value === startPage)?.path ?? "/";
}

export function isStartPage(value: unknown): value is StartPage {
  return START_PAGES.some((p) => p.value === value);
}
