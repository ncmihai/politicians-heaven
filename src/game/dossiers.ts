import type { EnemyKind } from "./types";

/** What the Monitorul Oficial knows about whoever hunts you: what they do, what to do about it, and where they come from. */
export interface Dossier {
  kind: EnemyKind;
  icon: string;
  /** Where you meet them. */
  where: string;
  does: string;
  answer: string;
  /** The real thing behind the joke. */
  real: string;
}

export const DOSSIERS: readonly Dossier[] = [
  {
    kind: "reporter",
    icon: "🎤",
    where: "Peste tot",
    does: "Vine din toate părțile, își ia loc în jurul tău și împinge microfonul. De la cinci în sus, nu mai poți fugi.",
    answer: "Nu-i lăsa să închidă cercul. Ieși printr-un gol, sau peste ei, cu Dodge.",
    real: "Ciorchinele de microfoane de la ieșirea din orice sediu de partid.",
  },
  {
    kind: "paparazzi",
    icon: "🛴",
    where: "Peste tot",
    does: "Se învârte în jurul tău pe trotinetă, frânează, marchează un cerc roșu și trage blițul. Apoi pleacă.",
    answer: "Ieși din cerc în 0,65 s. Dacă îl dobori, trotineta merge mai departe și îi ia pe ceilalți.",
    real: "Trotinetele lăsate pe toate trotuarele din București.",
  },
  {
    kind: "anchor",
    icon: "📺",
    where: "Peste tot",
    does: "Împinge pupitrul în față: oprește tot ce arunci și te lovește cu el.",
    answer: "Ocolește-l, se întoarce greu. Ce cade de sus sau explodează trece de pupitru. Și pupitrul se rupe.",
    real: "Dezbaterile în care moderatorul vorbește mai mult decât invitații.",
  },
  {
    kind: "cameraman",
    icon: "🎥",
    where: "Peste tot",
    does: "Stă la distanță și trage unde vei ajunge, nu unde ești.",
    answer: "Schimbă direcția. Nu alerga mult în linie dreaptă.",
    real: "Imagini exclusive, în reluare toată ziua.",
  },
  {
    kind: "troll",
    icon: "💬",
    where: "Peste tot",
    does: "Stă în spate și scrie. Cei legați de el, cu norul de comentarii deasupra, nu pot cădea.",
    answer: "Urmează punctele mov până la el. Când cade el, cad deodată toți cei pe care i-ai lovit destul.",
    real: "Postacii: oameni plătiți să comenteze sub nume false.",
  },
  {
    kind: "editor",
    icon: "📰",
    where: "La câteva minute, iar la Parlament în duel",
    does: "Ține prima pagină deasupra capului și trage câte trei deodată.",
    answer: "Treci printre lovituri, nu pe lângă ele. Doborât, îți dă de ales un bonus de două niveluri.",
    real: "Ultimul cuvânt a fost mereu al lui.",
  },
  {
    kind: "handcuff",
    icon: "🔗",
    where: "Peste tot",
    does: "Zboară drept la tine, se aprind și explodează după jumătate de secundă.",
    answer: "Fugi când auzi clichetul. Un Dodge ajunge.",
    real: "Cătușele din jurnalul de la ora 17.",
  },
  {
    kind: "bot",
    icon: "📱",
    where: "Pipera",
    does: "Sare în ritm cu ceilalți. O lovitură și cade, dar lăsat în pace 6 secunde devine doi.",
    answer: "Lovește-i cât sunt puțini. Copiile nu valorează nimic: nici aur, nici semnături.",
    real: "Pe 6 decembrie 2024, Curtea Constituțională a anulat alegerile prezidențiale. Documentele SRI vorbeau de 25.000 de conturi de TikTok.",
  },
  {
    kind: "masked",
    icon: "🚪",
    where: "Palatul de Justiție",
    does: "Vin patru în linie, arată pe unde trec și pleacă toți deodată, cu berbecul înainte.",
    answer: "Fă un pas în lateral. Cu un zid în spatele tău, se lovesc de el și amețesc.",
    real: "Perchezițiile acasă nu pot începe înainte de 6 dimineața. Așa că încep la 6.",
  },
  {
    kind: "voter",
    icon: "🪣",
    where: "Piața Victoriei",
    does: "Nimic din ce arunci n-o atinge. Vine încet și vrea ceva în găleată.",
    answer: "Las-o să vină: ia cât scrie deasupra ei și luptă 18 secunde pentru tine. Fără aur, primești găleata.",
    real: "Gălețile din campanii. La alegerile locale din 2016 candidații n-au mai avut voie să le împartă.",
  },
  {
    kind: "cocalar",
    icon: "🧢",
    where: "Berceni",
    does: "Îți ia din aur la fiecare atingere.",
    answer: "Doborât, îți dă înapoi dublu. Hoții cu sacul în spate fug: prinde-i când obosesc.",
    real: "Băieții care au mereu ceva de vândut.",
  },
  {
    kind: "turncoat",
    icon: "🧭",
    where: "Palatul Parlamentului",
    does: "La fiecare 4,5 secunde bate vântul și toți traseiștii trec deodată la tine sau împotriva ta.",
    answer: "Când scârțâie giruetele, depărtează-te de ei. Cât sunt cu tine, lovesc presa.",
    real: "În toamna lui 2014, o ordonanță le-a dat aleșilor locali 45 de zile să schimbe partidul fără să-și piardă mandatul. Peste 5.000 au făcut-o.",
  },
  {
    kind: "agent",
    icon: "👀",
    where: "Palatul Parlamentului",
    does: "Cât te uiți la el, citește ziarul. Cum te întorci, vine după tine și lovește din spate.",
    answer: "Uită-te în urmă din când în când. Cu ziarul în mână stă pe loc, deci îl poți lovi.",
    real: "„Băieții cu ochi albaștri”: așa le zice lumea celor de la servicii.",
  },
  {
    kind: "bear",
    icon: "🐻",
    where: "Pădurea Băneasa",
    does: "Doarme lângă tomberoane. Dacă intri în teritoriul lui, nu mai doarme.",
    answer: "Lasă-l în pace, sau pregătește-te. Doborât, lasă viață.",
    real: "Urșii care coboară după gunoi, vara, pe Transfăgărășan.",
  },
];

export const dossierOf = (kind: EnemyKind): Dossier | undefined => DOSSIERS.find((d) => d.kind === kind);
