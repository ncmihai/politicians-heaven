import { CHARACTERS } from "../game/characters";
import { EVOLUTIONS, EVOLVED_LEVEL, ITEM_MAP } from "../game/items";
import { PLATFORM_MAP } from "../game/platforms";
import { SYNERGY_MAP } from "../game/synergies";
import type { CharacterId, DamageSource, Killer, ItemId, PlatformId, PlayerState } from "../game/types";
import { INK } from "./palette";
import type { Printer } from "./print";

// Every run ends on the front page of Gazeta Raiului: who brought you down, what your build really did, and one thing
// to try next time. It is a real image, so it can be pasted into a chat.

export interface GazetteInfo {
  won: boolean;
  characterId: CharacterId;
  platform: PlatformId | null;
  killer: Killer | null;
  damageBy: PlayerState["damageBy"];
  items: Record<ItemId, number>;
  stage: number;
  seconds: number;
  level: number;
  kills: number;
  difficulty: string;
  seed: string;
  date: string;
}

interface Story {
  /** {N} stands for the candidate's name. */
  title: string;
  lead: string;
  tip: string;
}

const LOSS: Partial<Record<Killer, Story>> = {
  reporter: {
    title: "{N}, față în față cu reporterii",
    lead: "Au venit toți deodată și nimeni n-a mai răspuns la întrebări.",
    tip: "Reporterii închid un cerc în jurul tău. Ieși cât mai e un gol: un Dodge pe Space ajunge.",
  },
  paparazzi: {
    title: "{N} nu rezistă la bliț",
    lead: "Fotografia a ieșit bine. Candidatura, nu.",
    tip: "Când trotineta frânează, apare un cerc roșu. Ieși din el în 0,65 s.",
  },
  anchor: {
    title: "{N} pierde dezbaterea TV",
    lead: "Moderatorul a pus întrebarea. Răspunsul n-a mai venit.",
    tip: "Pupitrul oprește tot ce arunci din față. Ocolește-l: Moderatorul se întoarce mai încet decât alergi tu.",
  },
  cameraman: {
    title: "{N}, pe toate posturile",
    lead: "Imaginile fac înconjurul țării, în reluare.",
    tip: "Cameramanii trag unde vei ajunge. Nu alerga mult în linie dreaptă.",
  },
  editor: {
    title: "{N} nu trece de redacție",
    lead: "Redactorul-Șef a avut, ca de obicei, ultimul cuvânt.",
    tip: "Redactorii-Șefi trag câte trei deodată. Dodge printre lovituri, nu pe lângă ele.",
  },
  troll: {
    title: "{N}, făcut praf în comentarii",
    lead: "1.274 de oameni sunt de acord cu asta. Toți sunt același om.",
    tip: "Cât scrie Postacul, cei legați de el nu pot cădea. Caută-l în spatele lor.",
  },
  bot: {
    title: "{N}, depășit la număr de boți",
    lead: "Aveau toți aceeași poză de profil și aceeași părere.",
    tip: "Un bot lăsat în pace se dublează la 6 secunde. Lovește-i cât sunt puțini.",
  },
  masked: {
    title: "Descindere la {N}, ora 6 dimineața",
    lead: "Ușa era descuiată. Au intrat prin ea oricum.",
    tip: "Mascații pleacă drept înainte. Fă un pas în lateral, cu un zid în spate, și amețesc.",
  },
  voter: {
    title: "{N} n-a avut mărunt",
    lead: "Găleata era goală de la campania trecută.",
    tip: "Pe Pensionară n-o poți lovi. Ține la tine măcar 15 aur sau ocolește-o.",
  },
  turncoat: {
    title: "{N}, trădat de ai lui",
    lead: "Până acum câteva secunde erau colegi de partid.",
    tip: "Vântul se schimbă la 4,5 s. Când scârțâie giruetele, nu sta între traseiști.",
  },
  agent: {
    title: "{N} era ascultat de mult",
    lead: "Domnul cu ziarul stătea acolo de trei zile. Nu l-a văzut nimeni.",
    tip: "Cât te uiți la omul cu ziarul, stă pe loc. Mai uită-te și în spate.",
  },
  handcuff: {
    title: "{N}, cu cătușe la final",
    lead: "Au venit din cer, cu aripi, și au făcut clic.",
    tip: "Cătușele explodează la jumătate de secundă după ce se aprind. Un Dodge ajunge.",
  },
  bear: {
    title: "Ursul n-a votat cu {N}",
    lead: "Ministerul Mediului nu comentează cazurile individuale.",
    tip: "Ursul te lasă în pace dacă nu-i intri în teritoriu.",
  },
  mediaBoss: {
    title: "{N} iese din direct",
    lead: "Carul de Reportaj a filmat tot și a dat mai departe.",
    tip: "Lumina Carului nu trece de case, de stâlpi și de urnă. De aproape, nu apucă să se întoarcă după tine.",
  },
  justiceBoss: {
    title: "Sentință definitivă pentru {N}",
    lead: "Instanța Supremă nu mai admite niciun recurs.",
    tip: "Fă ce strigă: după trei ordine respectate la rând, fapta se prescrie și Instanța rămâne pe loc.",
  },
  smecher: {
    title: "{N}, călcat pe trecere",
    lead: "Martorii spun că BMW-ul avea și muzică.",
    tip: "Stai cu spatele la un stâlp și ferește-te în ultima clipă: dacă intră în el, rămâne pe loc.",
  },
  cocalar: {
    title: "{N} rămâne fără portofel",
    lead: "Băieții din Berceni n-au văzut nimic, n-au auzit nimic.",
    tip: "Cocalarii îți iau din aur la fiecare atingere. Dacă îi dobori, îl primești dublu.",
  },
  train: {
    title: "{N}, lovit de un tren întârziat",
    lead: "CFR anunță 47 de minute întârziere și își cere scuze călătorilor.",
    tip: "Când sună trenul, ai două secunde și jumătate să cobori de pe șine. Hoarda nu știe asta.",
  },
  influencer: {
    title: "{N} pierde la vizualizări",
    lead: "Influencerul a câștigat fără program, dar cu lumină bună.",
    tip: "Din cei patru, numai cel adevărat are umbră. Pe el să-l lovești.",
  },
  clone: {
    title: "{N}, învins de un cont fals",
    lead: "Avea trei zile vechime și niciun prieten.",
    tip: "Un cont fals doborât lasă un cerc roșu și te orbește. Fă doi pași înapoi.",
  },
  iliescu: {
    title: "Nemuritorul rămâne nemuritor",
    lead: "{N} a ajuns până la capăt. Capătul nu s-a clintit.",
    tip: "Între mandate, sparge ceasurile: fiecare rămas întreg îi dă viață înapoi.",
  },
};

const WITHDRAWN: Story = {
  title: "{N} se retrage din cursă",
  lead: "Motivele rămân necunoscute, mai ales pentru staff.",
  tip: "Ieși repede din hoardă: un Dodge pe Space te face de neatins cât ține.",
};

const VICTORY: Story = {
  title: "{N} câștigă alegerile!",
  lead: "Ion Iliescu recunoaște înfrângerea. Deocamdată.",
  tip: "Vrei mai greu? Mergi mai departe: păstrezi tot ce ai adunat.",
};

/** What the paper writes about a run. Kept apart from the drawing, so it can be tested. */
export function writeStory(info: Pick<GazetteInfo, "won" | "killer" | "characterId">): Story {
  const story = info.won ? VICTORY : ((info.killer && LOSS[info.killer]) || WITHDRAWN);
  const name = CHARACTERS[info.characterId].name;
  return { title: story.title.replace("{N}", name), lead: story.lead.replace("{N}", name), tip: story.tip };
}

function sourceName(source: DamageSource, info: Pick<GazetteInfo, "characterId" | "items">): string {
  const def = CHARACTERS[info.characterId];
  if (source === "primary") return def.primary.name;
  if (source === "special") return def.special.name;
  if (source === "trail") return "Dâra Fugarului";
  if (source === "convinced") return "Presa convinsă";
  if (source in SYNERGY_MAP) return SYNERGY_MAP[source as keyof typeof SYNERGY_MAP].name;
  const id = source as ItemId;
  const evo = info.items[id] >= EVOLVED_LEVEL ? EVOLUTIONS[id] : undefined;
  return evo ? evo.name : ITEM_MAP[id].name;
}

/** The sources that did the most, with their share of all damage. */
export function damageRanking(info: Pick<GazetteInfo, "damageBy" | "characterId" | "items">, top = 5): { name: string; share: number }[] {
  const all = Object.entries(info.damageBy) as [DamageSource, number][];
  const total = all.reduce((sum, [, n]) => sum + n, 0);
  if (total <= 0) return [];
  return all
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([source, n]) => ({ name: sourceName(source, info), share: n / total }));
}

const W = 1200;
const H = 750;
const wide = (px: number): string => `900 ${px}px "Anybody"`;
const plain = (px: number, weight = 500): string => `${weight} ${px}px "Familjen Grotesk"`;

function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draws the page. Needs both fonts loaded (main.ts waits for them at start). `shot` is the photograph of how it ended;
 * without one, the paper uses the portrait from its archive.
 */
export function drawGazette(canvas: HTMLCanvasElement, info: GazetteInfo, printer: Printer, shot: HTMLCanvasElement | null = null): void {
  const c = canvas.getContext("2d");
  if (!c) return;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const { title, lead, tip } = writeStory(info);
  canvas.setAttribute("aria-label", `Gazeta Raiului: ${title}. ${lead} ${tip}`);
  const rule = (x: number, y: number, w: number, h: number): void => c.fillRect(x, y, w, h);
  // canvas has no font-stretch everywhere, so wide letters are pulled wide by hand
  const print = (text: string, x: number, y: number, px: number, color: string, stretch: number, align: "left" | "center" | "right" = "left"): number => {
    c.save();
    c.font = wide(px);
    c.textAlign = align;
    c.translate(x, y);
    c.scale(stretch, 1);
    c.fillStyle = color;
    c.fillText(text, 0, 0);
    const width = c.measureText(text).width * stretch;
    c.restore();
    return width;
  };

  c.setTransform(1, 0, 0, 1, 0, 0);
  c.textBaseline = "alphabetic";
  c.fillStyle = info.won ? "#fff3c4" : INK.paper;
  c.fillRect(0, 0, W, H);

  // masthead
  c.fillStyle = INK.navy;
  c.font = plain(19);
  c.textAlign = "left";
  c.fillText(info.date, 44, 62);
  c.textAlign = "right";
  c.fillText(`Seed ${info.seed}`, W - 44, 62);
  print("Gazeta Raiului", W / 2, 70, 50, INK.navy, 1, "center");
  rule(44, 88, W - 88, 7);
  rule(44, 99, W - 88, 2);

  // headline: as large as it fits on two lines, with the red plate slipped a little
  let px = 99;
  let lines: string[];
  do {
    px -= 3;
    c.font = wide(px);
    lines = wrap(c, title, (W - 100) / 1.18);
  } while (lines.length > 2 && px > 40);
  let y = 99 + px * 0.98;
  for (const line of lines) {
    print(line, 48 + px * 0.06, y + px * 0.05, px, INK.red, 1.18);
    print(line, 44, y, px, INK.navy, 1.18);
    y += px * 0.96;
  }
  const top = Math.round(y - px * 0.5);
  const bottom = H - 118;

  // photo
  const pw = 372;
  const ph = bottom - top;
  if (shot) {
    // As much of it as fits, from the middle
    const part = Math.min(shot.width / pw, shot.height / ph);
    c.drawImage(shot, (shot.width - pw * part) / 2, (shot.height - ph * part) / 2, pw * part, ph * part, 44, top, pw, ph);
    c.fillStyle = INK.navy;
    c.font = plain(15, 700);
    c.textAlign = "left";
    const credit = info.won ? "Foto: arhiva campaniei" : "Foto: un paparazzo";
    c.fillRect(44, top, c.measureText(credit).width + 24, 28);
    c.fillStyle = INK.paper;
    c.fillText(credit, 56, top + 20);
  } else {
    const photo = document.createElement("canvas");
    const k = Math.min(window.devicePixelRatio || 1, 2);
    photo.width = pw * k;
    photo.height = ph * k;
    printer.portrait(photo, info.characterId, 0, 0);
    c.drawImage(photo, 44, top, pw, ph);
  }
  c.strokeStyle = INK.navy;
  c.lineWidth = 5;
  c.strokeRect(46.5, top + 2.5, pw - 5, ph - 5);
  if (!info.won) {
    c.save();
    c.translate(44 + pw * 0.6, top + ph * 0.8);
    c.rotate(-0.16);
    c.strokeStyle = INK.red;
    c.lineWidth = 6;
    c.fillStyle = INK.paper;
    c.globalAlpha = 0.92;
    c.fillRect(-118, -36, 236, 58);
    c.globalAlpha = 1;
    c.strokeRect(-118, -36, 236, 58);
    c.restore();
    c.save();
    c.translate(44 + pw * 0.6, top + ph * 0.8);
    c.rotate(-0.16);
    print("Respins", 0, 8, 40, INK.red, 1.1, "center");
    c.restore();
  }

  // the story
  const midX = 44 + pw + 34;
  const midW = 330;
  c.fillStyle = INK.navy;
  c.textAlign = "left";
  c.font = plain(27, 700);
  let ty = top + 26;
  for (const line of wrap(c, lead, midW)) {
    c.fillText(line, midX, ty);
    ty += 33;
  }
  ty += 8;
  const minutes = `${Math.floor(info.seconds / 60)}:${String(Math.floor(info.seconds % 60)).padStart(2, "0")}`;
  const facts: [string, string][] = [
    ["Etapa", info.stage > 3 ? String(info.stage) : `${info.stage} din 3`],
    ["Durata", minutes],
    ["Nivel", String(info.level)],
    ["Inamici doborâți", String(info.kills)],
    ["Dificultate", info.difficulty],
    ["Platforma", info.platform ? PLATFORM_MAP[info.platform].name : "fără"],
  ];
  const step = Math.min(37, (bottom - ty) / facts.length);
  for (const [label, value] of facts) {
    rule(midX, ty, midW, 2);
    c.font = plain(21);
    c.fillText(label, midX, ty + step * 0.68);
    c.font = plain(21, 700);
    c.textAlign = "right";
    c.fillText(value, midX + midW, ty + step * 0.68);
    c.textAlign = "left";
    ty += step;
  }

  // what the build really did
  const barX = midX + midW + 34;
  const barW = W - 44 - barX;
  rule(barX - 18, top, 2, bottom - top);
  print("Ce a lovit mai tare", barX, top + 22, 23, INK.navy, 1);
  const ranking = damageRanking(info);
  const best = ranking[0]?.share ?? 1;
  let by = top + 44;
  const rowH = Math.min(62, (bottom - by) / 5);
  for (const { name, share } of ranking) {
    c.fillStyle = INK.navy;
    c.font = plain(20, 700);
    c.fillText(name, barX, by + 16, barW - 56);
    c.textAlign = "right";
    c.fillText(`${Math.round(share * 100)}%`, barX + barW, by + 16);
    c.textAlign = "left";
    const w = Math.max(6, barW * (share / best));
    c.fillStyle = INK.red;
    c.fillRect(barX, by + 24, w, 17);
    c.save();
    c.beginPath();
    c.rect(barX, by + 24, w, 17);
    c.clip();
    c.fillStyle = INK.navy;
    for (let dx = 0; dx < w + 6; dx += 6) for (let dy = 0; dy < 4; dy++) {
      c.beginPath();
      c.arc(barX + dx + (dy % 2) * 3, by + 27 + dy * 5, 1.1 + 1.2 * (dx / barW), 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    by += rowH;
  }
  if (ranking.length === 0) {
    c.fillStyle = INK.navy;
    c.font = plain(20);
    c.fillText("Nimic. Nici măcar o promisiune.", barX, by + 16);
  }

  // advice, on a strip of highlighter
  c.fillStyle = INK.yellow;
  c.fillRect(44, H - 92, W - 88, 56);
  const tag = print(info.won ? "Și acum?" : "Data viitoare", 62, H - 55, 25, INK.navy, 1);
  c.fillStyle = INK.navy;
  c.font = plain(23, 700);
  c.fillText(tip, 62 + tag + 22, H - 56, W - 88 - tag - 60);
}
