import type { LocaleCode } from "../types";

export const learningSections = [
  { id: "interactive", path: "/interactive/", label: { ru: "Лаборатории", uk: "Лабораторії", en: "Laboratories" } },
] as const satisfies readonly { id: string; path: string; label: Record<LocaleCode, string> }[];
