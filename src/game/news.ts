import type { NewsKind, NewsState } from "./types";

export interface NewsDef {
  kind: NewsKind;
  title: string;
  effect: string;
  icon: string;
  duration: number;
}

export const FIRST_NEWS_AT_SEC = 55;
export const NEWS_GAP_SEC = 60;

/** Short random events that shake up the run; one airs roughly every 80 s. */
export const NEWS: Record<NewsKind, NewsDef> = {
  pomana: { kind: "pomana", title: "Pomană electorală", effect: "aur triplu de la inamici", icon: "💰", duration: 20 },
  greva: { kind: "greva", title: "Grevă la televiziuni", effect: "presa nu mai atacă de la distanță", icon: "✊", duration: 18 },
  pana: { kind: "pana", title: "Pană de curent", effect: "abia vezi, dar XP dublu", icon: "🔌", duration: 20 },
  editie: { kind: "editie", title: "Ediție specială", effect: "vin paparazzi, cu aur dublu", icon: "📸", duration: 18 },
};

const NEWS_KINDS = Object.keys(NEWS) as NewsKind[];

export function pickNews(rng: () => number, last: NewsKind | null): NewsKind {
  const pool = NEWS_KINDS.filter((k) => k !== last);
  return pool[Math.floor(rng() * pool.length)]!;
}

export function newsOnAir(news: NewsState | null, kind: NewsKind): boolean {
  return news !== null && news.kind === kind && news.remaining > 0;
}
