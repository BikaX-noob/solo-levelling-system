"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { getSupabase, supabaseConfigured, REMEMBER_PREF_KEY, REMEMBERED_EMAIL_KEY } from "@/lib/supabase";
import { setMusic, setSfxEnabled, sfx } from "@/lib/audio";
import { listTracks, putTrack, deleteTrack, clearTracks } from "@/lib/customMusic";
type CustomTrack = { id: string; name: string; size: number; url: string };

/* ============================== Types ============================== */
type Stat = "STR" | "AGI" | "INT" | "VIT" | "CHA";
type Item = { id: string; name: string; icon: string; rarity: string; desc: string; qty: number; kind: string; sell: number; equipped?: boolean };
type Quest = { id: string; title: string; desc: string; stat: Stat; exp: number; gold: number };
type Log = { date: string; exp: number; gold: number; done: number; total: number };
type State = {
  awakened: boolean; name: string; avatar: string; avatarImage?: string; timezone: string; goals: string[];
  calibration: string; level: number; exp: number; gold: number; statPoints: number;
  stats: Record<Stat, number>; hp: number; mp: number; fatigue: number;
  streak: number; lastDate: string; weekKey: string; monthKey: string;
  doneDaily: string[]; doneWeekly: string[]; doneMonthly: string[]; emergencyDone: string;
  fluteStage: number; inventory: Item[]; titles: string[]; history: Log[];
  fightsToday: number; bossWeek: string; wins: number; losses: number;
  penalty: boolean; expBoostUntil: string; focusUntil: string; redeemed: string[]; lastLoginBonus?: string;
};
const GOALS = [
  "Fit body + time to study & partner", "Unstoppable study mastery", "Learn flute (side quest)",
  "Discipline & honesty to myself", "A better life", "Avoid junk food & bad habits",
  "Mental peace", "Proper diet",
];
const fresh = (): State => ({
  awakened: false, name: "Bikash Kalita", avatar: "⚔️", avatarImage: "", timezone: "Asia/Kolkata", goals: [...GOALS],
  calibration: "HARDCORE", level: 1, exp: 0, gold: 50, statPoints: 0,
  stats: { STR: 10, AGI: 10, INT: 10, VIT: 10, CHA: 10 }, hp: 100, mp: 100, fatigue: 0,
  streak: 0, lastDate: "", weekKey: "", monthKey: "",
  doneDaily: [], doneWeekly: [], doneMonthly: [], emergencyDone: "",
  fluteStage: 0, inventory: [], titles: ["Weakest Hunter"], history: [],
  fightsToday: 0, bossWeek: "", wins: 0, losses: 0,
  penalty: false, expBoostUntil: "", focusUntil: "", redeemed: [], lastLoginBonus: "",
});
/* A brand-new / reset record: no awakening, or awakened but zero progress.
   Such a state must never overwrite an existing cloud record on sign-in. */
const isFreshState = (st: State): boolean =>
  !st.awakened ||
  (st.level <= 1 && st.exp === 0 && st.statPoints === 0 && st.gold <= 50 &&
    st.streak === 0 && st.fluteStage === 0 && st.wins === 0 && st.losses === 0 &&
    st.history.length === 0 && st.doneDaily.length === 0 &&
    st.doneWeekly.length === 0 && st.doneMonthly.length === 0 &&
    st.inventory.length === 0 && !st.lastLoginBonus &&
    Object.values(st.stats).every((v) => v <= 10));
const expNeed = (lvl: number) => 100 + (lvl - 1) * 40;
function rankOf(lvl: number) {
  if (lvl >= 100) return { rank: "MONARCH", title: "Shadow Monarch", theme: "theme-monarch" };
  if (lvl >= 50) return { rank: "S", title: "Shadow Lord", theme: "theme-shadowlord" };
  if (lvl >= 25) return { rank: "B", title: "Necromancer", theme: "theme-necromancer" };
  if (lvl >= 10) return { rank: "D", title: "Player", theme: "theme-player" };
  return { rank: "E", title: "Weakest Hunter", theme: "theme-weak" };
}
const SHADOWS = [
  { name: "Igris", lvl: 10, icon: "🗡️", bonus: "+5% EXP", power: "Blood-Red Commander: every quest and battle grants +5% EXP." },
  { name: "Tank", lvl: 25, icon: "🐻", bonus: "+10% gold", power: "The great bear hauls your spoils: +10% gold from every reward." },
  { name: "Beru", lvl: 50, icon: "🐜", bonus: "+10% EXP, ARISE", power: "Ant King devotion: +10% EXP on everything, and the ARISE awakening." },
  { name: "Kaisel", lvl: 100, icon: "🐉", bonus: "Monarch's mount", power: "The Monarch's dragon mount: Shadow Monarch form, maximum System power." },
  { name: "???", lvl: 999, icon: "❓", bonus: "Mystery slot", power: "A shadow even the System has not named yet." },
];
/* Goal progress from real tracked signals only: linked stat growth
   (base 10 -> 100), flute stages cleared, day streak, player level,
   and recorded quest-completion rate in history. */
function goalProgress(goal: string, s: State): number {
  const g = goal.toLowerCase();
  const statPct = (v: number) => Math.min(100, Math.max(0, ((v - 10) / 90) * 100));
  let pct: number;
  if (g.includes("flute")) pct = (s.fluteStage / FLUTE.length) * 100;
  else if (g.includes("discipline") || g.includes("honesty")) pct = Math.min(100, (s.streak / 30) * 100);
  else if (g.includes("better life")) pct = Math.min(100, s.level);
  else if (g.includes("peace")) {
    const done = s.history.reduce((a, h) => a + h.done, 0);
    const total = s.history.reduce((a, h) => a + h.total, 0);
    pct = total > 0 ? (done / total) * 100 : 0;
  }
  else if (g.includes("study") || g.includes("smart")) pct = statPct(s.stats.INT);
  else if (g.includes("fit") || g.includes("body")) pct = statPct(s.stats.STR);
  else if (g.includes("junk") || g.includes("diet") || g.includes("habit")) pct = statPct(s.stats.VIT);
  else if (g.includes("partner")) pct = statPct(s.stats.CHA);
  else pct = Math.min(100, s.level);
  return Math.round(pct);
}
/* ============================== Quest pools ============================== */
const POOLS: Record<string, Quest[]> = {
  STR: [
    { id: "walk", title: "30-Minute Walk", desc: "Brisk walk. No phone scrolling.", stat: "STR", exp: 25, gold: 15 },
    { id: "stairs", title: "Stair Climbs", desc: "10 rounds of stairs, steady pace.", stat: "STR", exp: 25, gold: 15 },
    { id: "plank", title: "Plank Hold", desc: "3 sets, hold as long as form stays clean.", stat: "STR", exp: 25, gold: 15 },
    { id: "mobility", title: "Mobility & Stretch", desc: "15 minutes full-body mobility.", stat: "STR", exp: 25, gold: 15 },
    { id: "skip", title: "Skip Rope", desc: "10 minutes total, broken into sets.", stat: "STR", exp: 25, gold: 15 },
  ],
  INT: [
    { id: "revise", title: "Revise Yesterday", desc: "Re-read and recall yesterday's notes.", stat: "INT", exp: 25, gold: 15 },
    { id: "problems", title: "10 Problems", desc: "Solve 10 study problems, no shortcuts.", stat: "INT", exp: 25, gold: 15 },
    { id: "feynman", title: "Feynman Teach-Back", desc: "Teach one concept aloud like a professor.", stat: "INT", exp: 25, gold: 15 },
    { id: "petro", title: "Petroleum Reading", desc: "5 pages of a petroleum text. ASP/EOR counts double in spirit.", stat: "INT", exp: 25, gold: 15 },
    { id: "flash", title: "Flashcard Assault", desc: "30 flashcards, formulas and definitions.", stat: "INT", exp: 25, gold: 15 },
  ],
  AGI: [
    { id: "sa", title: "Sa Practice", desc: "10 minutes clean Sa, steady breath.", stat: "AGI", exp: 25, gold: 15 },
    { id: "sargam", title: "Sargam Up-Down", desc: "Sa to Sa' and back, clean and slow.", stat: "AGI", exp: 25, gold: 15 },
    { id: "alankar", title: "Alankar Set", desc: "One full alankar set at steady tempo.", stat: "AGI", exp: 25, gold: 15 },
    { id: "record", title: "Record Practice", desc: "Record one practice clip and listen back.", stat: "AGI", exp: 25, gold: 15 },
    { id: "phrase", title: "Learn a Phrase", desc: "Learn one new phrase of a song.", stat: "AGI", exp: 25, gold: 15 },
  ],
  VIT: [
    { id: "meditate", title: "Mental Peace", desc: "10 minutes meditation / breathing. Gentle, no penalty.", stat: "VIT", exp: 25, gold: 15 },
    { id: "nojunk", title: "No Junk Today", desc: "Zero junk food. The Slime starves.", stat: "VIT", exp: 25, gold: 15 },
    { id: "water", title: "2L Water", desc: "Hydrate like a hunter, not a houseplant.", stat: "VIT", exp: 25, gold: 15 },
    { id: "protein", title: "Protein Every Meal", desc: "Dal, eggs, paneer, soya, milk/curd — every meal.", stat: "VIT", exp: 25, gold: 15 },
    { id: "fruitveg", title: "Fruit + Vegetables", desc: "One fruit; vegetables at lunch and dinner.", stat: "VIT", exp: 25, gold: 15 },
    { id: "nosugar", title: "No Sugary Drink", desc: "Water wins today.", stat: "VIT", exp: 25, gold: 15 },
    { id: "gratitude", title: "Gratitude Journal", desc: "3 honest lines. Truth to yourself.", stat: "VIT", exp: 25, gold: 15 },
    { id: "sleep", title: "Early Sleep", desc: "In bed by your set time. Recovery is training.", stat: "VIT", exp: 25, gold: 15 },
  ],
  CHA: [
    { id: "call", title: "Quality Call", desc: "20+ minute quality call with your partner.", stat: "CHA", exp: 25, gold: 15 },
    { id: "message", title: "Thoughtful Message", desc: "Send a thoughtful message or photo.", stat: "CHA", exp: 25, gold: 15 },
    { id: "planjan", title: "Plan the Date", desc: "Plan quality time together, January and beyond.", stat: "CHA", exp: 25, gold: 15 },
    { id: "watch", title: "Watch Together", desc: "Watch something together, even from afar.", stat: "CHA", exp: 25, gold: 15 },
    { id: "discipline", title: "Discipline Protocol", desc: "Wake on time, tidy desk, plan tomorrow in 5 minutes.", stat: "CHA", exp: 25, gold: 15 },
  ],
};
const WEEKLY: Quest[] = [
  { id: "w-streak", title: "5/7 Days Cleared", desc: "Complete daily quests on 5 of 7 days.", stat: "VIT", exp: 100, gold: 60 },
  { id: "w-study", title: "Long Study Block", desc: "One 3-hour study block with breaks.", stat: "INT", exp: 100, gold: 60 },
  { id: "w-mock", title: "Mock Test", desc: "One full mock / revision test.", stat: "INT", exp: 100, gold: 60 },
  { id: "w-flute", title: "Clean Flute Recording", desc: "Full sargam/alankar set, clean, on recording.", stat: "AGI", exp: 100, gold: 60 },
  { id: "w-partner", title: "Longer Date / Call", desc: "One longer quality-time session with your partner.", stat: "CHA", exp: 100, gold: 60 },
  { id: "w-diet", title: "Clean-Diet Week", desc: "5/7 clean-diet days, junk max once, one meal-prep.", stat: "VIT", exp: 100, gold: 60 },
  { id: "w-money", title: "Money Quest", desc: "Pitch one client, post one Short, or design practice.", stat: "CHA", exp: 100, gold: 80 },
  { id: "w-boss", title: "Sunday Boss Quest", desc: "The week's hardest task, faced head-on.", stat: "STR", exp: 200, gold: 100 },
];
const MONTHLY: Quest[] = [
  { id: "m-fit", title: "Fitness Milestone", desc: "50 push-ups in a day or a 5 km run.", stat: "STR", exp: 400, gold: 200 },
  { id: "m-study", title: "Study Milestone", desc: "Finish a unit/subject or top a class test.", stat: "INT", exp: 400, gold: 200 },
  { id: "m-flute", title: "Flute Milestone", desc: "Play one full simple song.", stat: "AGI", exp: 400, gold: 200 },
  { id: "m-love", title: "Relationship Milestone", desc: "In-person date planned and done (January onwards).", stat: "CHA", exp: 400, gold: 200 },
  { id: "m-money", title: "First ₹500", desc: "Earn your first ₹500 / first client.", stat: "CHA", exp: 400, gold: 250 },
  { id: "m-diet", title: "21 Clean-Diet Days", desc: "21 clean days + learn 3 simple healthy recipes.", stat: "VIT", exp: 400, gold: 200 },
  { id: "m-peace", title: "Peace Milestone", desc: "Meditation / journaling streak built.", stat: "VIT", exp: 400, gold: 200 },
];
const EMERGENCY: Quest[] = [
  { id: "e-squats", title: "50 Squats NOW", desc: "Before midnight, Player.", stat: "STR", exp: 60, gold: 40 },
  { id: "e-revise", title: "10-Minute Revision", desc: "Focused. Phone away.", stat: "INT", exp: 60, gold: 40 },
  { id: "e-call", title: "Call Partner / Family", desc: "Real voice, real connection.", stat: "CHA", exp: 60, gold: 40 },
  { id: "e-breath", title: "5-Minute Breathing Reset", desc: "Slow down to speed up.", stat: "VIT", exp: 60, gold: 40 },
  { id: "e-walk", title: "Water + 10-Minute Walk", desc: "Move, Player.", stat: "STR", exp: 60, gold: 40 },
  { id: "e-plan", title: "Write Tomorrow's Plan", desc: "5 lines. Future you says thanks.", stat: "INT", exp: 60, gold: 40 },
  { id: "e-nophone", title: "No Phone 30 Minutes", desc: "Defeat the Distraction Imp.", stat: "VIT", exp: 60, gold: 40 },
  { id: "e-help", title: "Help Someone", desc: "Home, hostel, anywhere. Be useful.", stat: "CHA", exp: 60, gold: 40 },
];
const FLUTE = [
  { title: "First Breath", desc: "Clean Sa held 10 seconds.", exp: 100 },
  { title: "Sargam Awakening", desc: "Sa to Sa' and back cleanly.", exp: 150 },
  { title: "Alankar Path", desc: "5 alankars clean at steady tempo.", exp: 200 },
  { title: "First Melody", desc: "Play one full simple song.", exp: 300 },
  { title: "Raag Initiate", desc: "Raag Bhupali phrases.", exp: 400 },
  { title: "Performer", desc: "Record and share a full piece.", exp: 600 },
  { title: "Flute Mastery", desc: "Advanced raag + improvisation. Title: Bansuri Bard.", exp: 1500 },
];
const MONSTERS = [
  { id: "slime", name: "Junk Food Slime", icon: "🍔", rank: "E", hp: 60, atk: 8, def: 2, exp: 30, gold: 25, minLvl: 1, drop: "Slime Core", boss: false },
  { id: "imp", name: "Distraction Imp", icon: "📱", rank: "E", hp: 80, atk: 10, def: 3, exp: 40, gold: 30, minLvl: 1, drop: "Imp Fang", boss: false },
  { id: "wraith", name: "Laziness Wraith", icon: "👻", rank: "D", hp: 140, atk: 14, def: 5, exp: 70, gold: 50, minLvl: 5, drop: "Wraith Essence", boss: false },
  { id: "golem", name: "Procrastination Golem", icon: "🗿", rank: "D", hp: 220, atk: 16, def: 9, exp: 100, gold: 70, minLvl: 10, drop: "Golem Heart", boss: false },
  { id: "shadow", name: "Self-Doubt Shadow", icon: "🌑", rank: "C", hp: 320, atk: 20, def: 10, exp: 150, gold: 100, minLvl: 18, drop: "Shadow Essence", boss: false },
  { id: "dragon", name: "Exam Anxiety Dragon", icon: "🐲", rank: "B", hp: 520, atk: 26, def: 14, exp: 300, gold: 200, minLvl: 25, drop: "Dragon Scale", boss: true },
  { id: "igris-boss", name: "Blood-Red Commander Igris", icon: "🩸", rank: "A", hp: 800, atk: 34, def: 18, exp: 500, gold: 350, minLvl: 40, drop: "Knight's Helm", boss: true },
  { id: "beru-boss", name: "Ant King Beru", icon: "🐜", rank: "S", hp: 1300, atk: 44, def: 24, exp: 900, gold: 600, minLvl: 50, drop: "Ant King's Core", boss: true },
  { id: "architect", name: "The Architect", icon: "👁️", rank: "S+", hp: 2200, atk: 58, def: 32, exp: 2000, gold: 1200, minLvl: 75, drop: "System Fragment", boss: true },
];
const SHOP: Omit<Item, "qty">[] = [
  { id: "focus", name: "Focus Potion", icon: "🧪", rarity: "rare", desc: "Double INT quest EXP for 24h.", kind: "consumable", sell: 20 },
  { id: "expboost", name: "EXP Boost", icon: "⚡", rarity: "rare", desc: "+50% all EXP for 24h.", kind: "consumable", sell: 25 },
  { id: "shield", name: "Penalty Shield", icon: "🛡️", rarity: "epic", desc: "Blocks one penalty / protects streak.", kind: "consumable", sell: 40 },
  { id: "rest", name: "Rest Token", icon: "🌙", rarity: "rare", desc: "One guilt-free rest day, streak safe.", kind: "consumable", sell: 30 },
  { id: "elixir", name: "Recovery Elixir", icon: "💚", rarity: "rare", desc: "Fatigue reset, HP/MP restored.", kind: "consumable", sell: 20 },
  { id: "box", name: "Random Reward Box", icon: "🎁", rarity: "epic", desc: "Open for a beneficial surprise.", kind: "box", sell: 35 },
  { id: "gloves", name: "Hunter's Gloves", icon: "🧤", rarity: "rare", desc: "Equipment: +5% EXP.", kind: "equipment", sell: 60 },
  { id: "boots", name: "Shadow Boots", icon: "🥾", rarity: "epic", desc: "Equipment: +8% EXP.", kind: "equipment", sell: 110 },
  { id: "bansuri", name: "Krishna's Bansuri", icon: "🪈", rarity: "legendary", desc: "Equipment: +15% AGI EXP.", kind: "equipment", sell: 300 },
];
const PRICES: Record<string, number> = { focus: 80, expboost: 100, shield: 180, rest: 120, elixir: 70, box: 150, gloves: 250, boots: 450, bansuri: 1200 };
const REAL_LIFE = [
  { id: "treat", name: "Guilt-free treat meal", icon: "🍽️", price: 300 },
  { id: "movie", name: "Movie with partner", icon: "🎬", price: 400 },
  { id: "book", name: "New book", icon: "📚", price: 350 },
  { id: "fluteacc", name: "Flute accessory", icon: "🪈", price: 500 },
  { id: "design", name: "Design tool month", icon: "🎨", price: 600 },
  { id: "restday", name: "Full rest day", icon: "🏖️", price: 800 },
];
/* ============================== Helpers ============================== */
function seedRand(seed: string) { let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); } return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; }; }
function pick<T>(arr: T[], seed: string): T { return arr[Math.floor(seedRand(seed)() * arr.length)]; }
function istDate(d = new Date()) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d); }
function istHour() { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date())); }
function weekKeyOf(dateStr: string) { const d = new Date(dateStr + "T00:00:00Z"); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10); }
function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<T>((_resolve, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
  ]);
}
/* Turn a Supabase/network failure into a short, honest reason for the
   sync bar. Never includes tokens or secrets. */
function describeSyncError(err: any): string {
  const code = String(err?.code || err?.status || "");
  const msg = String(err?.message || err || "");
  if (/timeout/i.test(msg)) return "cloud took too long to answer (slow network)";
  if (code === "42501" || /permission denied|row-level security|rls/i.test(msg)) return "cloud refused access (permission) — sign out and sign in again";
  if (code === "401" || code === "403" || /jwt|token|session|not authenticated|invalid claim/i.test(msg)) return "session expired — sign in again";
  if (/failed to fetch|network|load failed/i.test(msg)) return "could not reach the cloud (network)";
  if (code.startsWith("PGRST")) return `cloud database error (${code})`;
  return msg ? msg.slice(0, 90) : "unknown cloud error";
}
function grind(lvl: number, cal: string) {
  const base = cal === "HARDCORE+" ? 40 : cal === "HARDCORE" ? 30 : 20;
  const reps = Math.min(100, base + (lvl - 1) * 2);
  const km = Math.min(10, 2 + Math.floor((lvl - 1) / 5));
  return { reps, km };
}

/* ============================== FX components ============================== */
function CountUp({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    const from = prev.current; const to = value; prev.current = value;
    if (from === to) { setDisplay(to); return; }
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setDisplay(to); return; }
    const start = performance.now(); const dur = 650; let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / dur);
      setDisplay(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{display.toLocaleString()}{suffix}</>;
}
function Burst({ burstKey }: { burstKey: number }) {
  if (!burstKey) return null;
  return (
    <div className="burst" key={burstKey} aria-hidden="true">
      {Array.from({ length: 42 }).map((_, i) => {
        const angle = (i / 42) * Math.PI * 2 + (i % 5) * 0.13;
        const dist = 90 + ((i * 53) % 170);
        return <i key={i} style={{
          ["--bx" as any]: `${Math.cos(angle) * dist}px`,
          ["--by" as any]: `${Math.sin(angle) * dist - 60}px`,
          ["--bh" as any]: `${[190, 210, 265, 45, 150][i % 5]}`,
          animationDelay: `${(i % 7) * 18}ms`,
        }} />;
      })}
      <span className="burst-ring" /><span className="burst-ring delay" />
    </div>
  );
}

/* ============================== App ============================== */
export default function Page() {
  const [s, setS] = useState<State>(fresh());
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState("home");
  const [qtab, setQtab] = useState("daily");
  const [toast, setToast] = useState("");
  const [levelUp, setLevelUp] = useState(0);
  const [user, setUser] = useState<any>(null);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [tracks, setTracks] = useState<CustomTrack[]>([]);
  const [nowPlaying, setNowPlaying] = useState<string>("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const tracksRef = useRef<CustomTrack[]>([]);
  const nowPlayingRef = useRef<string>("");
  const [sfxOn, setSfxOn] = useState(true);
  const [burstKey, setBurstKey] = useState(0);
  const [notifPerm, setNotifPerm] = useState<string>("default");
  const [notifEmergency, setNotifEmergency] = useState(true);
  const [notifDaily, setNotifDaily] = useState(false);
  const [dailyTime, setDailyTime] = useState("08:00");
  const rememberRef = useRef(true);
  const [battle, setBattle] = useState<{ m: any; log: string[]; php: number; mhp: number; over: boolean } | null>(null);
  const saveTimer = useRef<any>(null);
  const [online, setOnline] = useState(true);
  const [syncStatus, setSyncStatus] = useState<"synced" | "syncing" | "pending" | "offline" | "local" | "error" | "auth">("local");
  const [syncError, setSyncError] = useState("");
  const retryTimer = useRef<any>(null);
  const retryAttempt = useRef(0);
  const userRef = useRef<any>(null);
  const stateRef = useRef<State>(s);
  const metaRef = useRef<{ lastModified: number; dirty: boolean; userId?: string }>({ lastModified: 0, dirty: false });
  const syncingRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const forceUploadRef = useRef(false); // intentional in-app Reset only
  const today = istDate(); const wk = weekKeyOf(today); const mk = today.slice(0, 7);
  const { rank, title, theme } = rankOf(s.level);
  const g = grind(s.level, s.calibration);

  const daily: Quest[] = useMemo(() => [
    { id: "grind", title: "Jinwoo Grind", desc: `${g.reps} push-ups · ${g.reps} sit-ups · ${g.reps} squats · ${g.km} km run/walk. Scaling to 100/100/100/10km. Stop if pain/dizziness.`, stat: "STR", exp: 25, gold: 20 },
    { id: "study", title: "Study Session", desc: s.calibration === "HARDCORE+" ? "3 focused hours, phone away." : "2 focused hours, phone away.", stat: "INT", exp: 25, gold: 20 },
    { id: "flute", title: "Flute Practice", desc: "20 minutes bansuri. Sa first, always.", stat: "AGI", exp: 25, gold: 20 },
    pick(POOLS.STR, today + "str"), pick(POOLS.INT, today + "int"),
    pick(POOLS.VIT, today + "vit"), pick(POOLS.CHA, today + "cha"),
    { id: "secret", title: "Secret Quest", desc: pick(["Pitch one client today.", "Post one Short / design today.", "Revise ASP flooding for 15 minutes.", "Write tomorrow's plan tonight.", "Help one person without being asked."], today + "secret"), stat: "CHA", exp: 50, gold: 40 },
  ], [today, g.reps, g.km, s.calibration]);
  const emergency = useMemo(() => pick(EMERGENCY, today + "emg"), [today]);
  const emergencyHour = useMemo(() => 9 + Math.floor(seedRand(today + "hour")() * 11), [today]);
  const emergencyActive = istHour() >= emergencyHour && s.emergencyDone !== today;

  function showToast(msg: string) { setToast(msg); setTimeout(() => setToast(""), 4200); }
  /* ---- offline-first persistence + timestamp sync ----
     Every action saves to localStorage immediately with a monotonic
     lastModified stamp and a dirty flag. When online, syncNow() compares
     that stamp with the cloud row's updated_at: newer state wins, so an
     offline device uploads on reconnect and a stale device downloads
     instead of overwriting newer progress. */
  function saveMeta() {
    try { localStorage.setItem("solo-levelling-state-meta", JSON.stringify(metaRef.current)); } catch {}
  }
  function saveLocal(next: State) {
    try { localStorage.setItem("solo-levelling-state", JSON.stringify(next)); } catch {}
    saveMeta();
  }
  function applyRollover(input: State): { state: State; changed: boolean } {
    const st: State = { ...input, inventory: input.inventory.map((i) => ({ ...i })) };
    let changed = false;
    if (st.lastDate && st.lastDate !== today) {
      changed = true;
      const missed = st.doneDaily.length < 4;
      const shield = st.inventory.find((i) => i.id === "shield" && i.qty > 0);
      const rest = st.inventory.find((i) => i.id === "rest" && i.qty > 0);
      if (!missed) st.streak += 1;
      else if (shield) { shield.qty -= 1; }
      else if (rest) { rest.qty -= 1; }
      else { st.streak = 0; st.penalty = true; }
      st.doneDaily = []; st.fightsToday = 0; st.fatigue = Math.max(0, st.fatigue - 60);
      st.hp = Math.min(100, st.hp + 40); st.mp = 100;
    }
    if (st.weekKey !== wk) { st.doneWeekly = []; st.weekKey = wk; changed = true; }
    if (st.monthKey !== mk) { st.doneMonthly = []; st.monthKey = mk; changed = true; }
    if (st.lastDate !== today) { st.lastDate = today; changed = true; }
    const before = st.inventory.length;
    st.inventory = st.inventory.filter((i) => i.qty > 0);
    if (st.inventory.length !== before) changed = true;
    return { state: st, changed };
  }
  function persist(next: State) {
    setS(next);
    stateRef.current = next;
    metaRef.current = {
      lastModified: Math.max(Date.now(), metaRef.current.lastModified + 1),
      dirty: true,
      userId: userRef.current?.id ?? metaRef.current.userId,
    };
    saveLocal(next);
    if (!navigator.onLine) setSyncStatus("offline");
    else if (userRef.current) {
      setSyncStatus("pending");
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => { syncNow(); }, 700);
    } else setSyncStatus("local");
  }
  async function uploadState(client: any, u: any, snapshot: State, modifiedAt: number) {
    const { data, error } = await withTimeout<any>(
      client.from("player_state").upsert({ user_id: u.id, state: snapshot }, { onConflict: "user_id" }).select("updated_at").maybeSingle(),
      30000
    );
    if (error) throw error;
    const serverAt = data?.updated_at ? Date.parse(data.updated_at) : Date.now();
    if (metaRef.current.lastModified === modifiedAt) {
      metaRef.current = { lastModified: Math.max(modifiedAt, serverAt), dirty: false, userId: u.id };
      saveMeta();
      setSyncStatus("synced");
    } else {
      // Player kept playing during the upload: stay dirty and sync again.
      metaRef.current = { ...metaRef.current, dirty: true, userId: u.id };
      saveMeta();
      setSyncStatus("pending");
      syncQueuedRef.current = true;
    }
  }
  function scheduleSyncRetry() {
    clearTimeout(retryTimer.current);
    const delay = Math.min(60000, 5000 * Math.pow(2, retryAttempt.current));
    retryAttempt.current += 1;
    retryTimer.current = setTimeout(() => { if (navigator.onLine && userRef.current) syncNow(); }, delay);
  }
  /* Find the client that actually holds a live session. The remember-me
     toggle uses two clients with the same storage key but different
     storage backends (local vs session), and the cached-user fallback can
     set userRef without a valid token — syncing through the wrong client
     sends unauthenticated requests that RLS rejects. Check both, refresh
     once, and only then declare the session dead. */
  async function resolveSessionClient(preferred?: any): Promise<{ client: any; user: any } | null> {
    const candidates = [preferred, getSupabase(rememberRef.current), getSupabase(true), getSupabase(false)]
      .filter((c, i, arr) => c && arr.indexOf(c) === i);
    for (const c of candidates) {
      try {
        const { data } = await withTimeout<any>(c.auth.getSession(), 8000);
        if (data?.session?.user) {
          rememberRef.current = c === getSupabase(false) ? false : true;
          return { client: c, user: data.session.user };
        }
      } catch {}
    }
    for (const c of candidates) {
      try {
        const { data, error } = await withTimeout<any>(c.auth.refreshSession(), 10000);
        if (!error && data?.session?.user) {
          rememberRef.current = c === getSupabase(false) ? false : true;
          return { client: c, user: data.session.user };
        }
      } catch {}
    }
    return null;
  }
  async function syncNow(preferredClient?: any) {
    if (!userRef.current && !preferredClient) { setSyncStatus("local"); return; }
    if (!navigator.onLine) { setSyncStatus("offline"); return; }
    if (syncingRef.current) { syncQueuedRef.current = true; return; }
    syncingRef.current = true;
    setSyncStatus("syncing");
    try {
      const resolved = await resolveSessionClient(preferredClient);
      if (!resolved) {
        // Truly signed out / dead session: say so honestly instead of
        // pretending the cloud record is linked.
        setUser(null); userRef.current = null;
        setSyncError("session expired");
        setSyncStatus("auth");
        return;
      }
      const client = resolved.client;
      const u = resolved.user;
      setUser(u); userRef.current = u;
      const { data: row, error } = await withTimeout<any>(
        client.from("player_state").select("state, updated_at").eq("user_id", u.id).maybeSingle(),
        20000
      );
      if (error) throw error;
      const cloudAt = row?.updated_at ? Date.parse(row.updated_at) : 0;
      const meta = metaRef.current;
      const differentUser = Boolean(meta.userId && meta.userId !== u.id);
      const cloudState = row?.state ? { ...fresh(), ...row.state } : null;
      // DATA-SAFETY GUARD: a fresh/unawakened local record (new laptop,
      // new browser, reset state) must load the cloud record, never
      // overwrite it — regardless of timestamps. Only an explicit in-app
      // Reset (forceUploadRef) may replace cloud progress with a fresh state.
      const freshLocal = isFreshState(stateRef.current);
      const adoptCloud = Boolean(cloudState) && !forceUploadRef.current &&
        (differentUser || cloudAt > meta.lastModified ||
          (freshLocal && !isFreshState(cloudState as State)) ||
          (freshLocal && (cloudState as State).awakened));
      if (cloudState && adoptCloud) {
        const { state: adopted, changed } = applyRollover(cloudState as State);
        setS(adopted);
        stateRef.current = adopted;
        metaRef.current = {
          lastModified: changed ? Math.max(Date.now(), cloudAt + 1) : cloudAt,
          dirty: changed,
          userId: u.id,
        };
        saveLocal(adopted);
        if (changed) await uploadState(client, u, adopted, metaRef.current.lastModified);
        else setSyncStatus("synced");
      } else if (!row && freshLocal && !forceUploadRef.current) {
        // Brand-new account, nothing played yet: do not create an empty
        // cloud record. Awakening/play will persist and upload for real.
        metaRef.current = { ...meta, dirty: false, userId: u.id };
        saveMeta();
        setSyncStatus("synced");
      } else if (meta.dirty || !row || meta.lastModified > cloudAt || forceUploadRef.current) {
        forceUploadRef.current = false;
        await uploadState(client, u, stateRef.current, meta.lastModified);
      } else {
        metaRef.current = { ...meta, dirty: false, userId: u.id };
        saveMeta();
        setSyncStatus("synced");
      }
      retryAttempt.current = 0;
      setSyncError("");
    } catch (err: any) {
      // Local progress is already saved; surface the real reason and
      // retry with backoff while online.
      console.error("[solo-sync] sync failed:", { code: err?.code, status: err?.status, message: err?.message, details: err?.details, hint: err?.hint });
      setSyncError(describeSyncError(err));
      if (navigator.onLine) { setSyncStatus("error"); scheduleSyncRetry(); }
      else setSyncStatus("offline");
    } finally {
      syncingRef.current = false;
      if (syncQueuedRef.current) {
        syncQueuedRef.current = false;
        setTimeout(() => { syncNow(); }, 400);
      }
    }
  }
  function logHistory(next: State, exp: number, gold: number, doneDelta = 0) {
    const h = [...next.history]; const i = h.findIndex((x) => x.date === today);
    if (i >= 0) h[i] = { ...h[i], exp: h[i].exp + exp, gold: h[i].gold + gold, done: h[i].done + doneDelta, total: daily.length };
    else h.push({ date: today, exp, gold, done: doneDelta, total: daily.length });
    next.history = h.slice(-120);
  }
  function grant(base: State, expIn: number, goldIn: number, stat?: Stat) {
    const next = { ...base, stats: { ...base.stats }, inventory: base.inventory.map((i) => ({ ...i })), titles: [...base.titles] };
    let mult = 1;
    if (next.expBoostUntil >= today) mult += 0.5;
    if (stat === "INT" && next.focusUntil >= today) mult += 1;
    if (stat === "AGI" && next.inventory.some((i) => i.id === "bansuri" && i.equipped)) mult += 0.15;
    if (next.inventory.some((i) => i.id === "gloves" && i.equipped)) mult += 0.05;
    if (next.inventory.some((i) => i.id === "boots" && i.equipped)) mult += 0.08;
    if (next.level >= 50) mult += 0.1; else if (next.level >= 10) mult += 0.05;
    const exp = Math.round(expIn * mult);
    const gold = Math.round(goldIn * (next.level >= 25 ? 1.1 : 1));
    next.exp += exp; next.gold += gold;
    logHistory(next, exp, gold);
    let ups = 0;
    while (next.exp >= expNeed(next.level)) {
      next.exp -= expNeed(next.level); next.level += 1; ups++;
      next.statPoints += 3; next.hp = 100; next.mp = 100; next.fatigue = 0;
      addItem(next, { id: "box", name: "Random Reward Box", icon: "🎁", rarity: "epic", desc: "Open for a beneficial surprise.", kind: "box", sell: 35 });
      const r = rankOf(next.level);
      if (!next.titles.includes(r.title)) next.titles.push(r.title);
    }
    if (ups > 0) { setLevelUp(next.level); setTimeout(() => sfx(next.level >= 50 ? "arise" : "levelup"), 60); setBurstKey(Date.now()); }
    return { next, exp, gold };
  }
  function addItem(state: State, item: Omit<Item, "qty">) {
    const ex = state.inventory.find((i) => i.id === item.id && i.kind !== "equipment");
    if (ex) ex.qty += 1; else state.inventory.push({ ...item, qty: 1 });
  }
  /* ---- load + rollover (offline-first) ---- */
  useEffect(() => {
    (async () => {
      let st: State | null = null;
      try { const raw = localStorage.getItem("solo-levelling-state"); if (raw) st = { ...fresh(), ...JSON.parse(raw) }; } catch {}
      try {
        const rawMeta = localStorage.getItem("solo-levelling-state-meta");
        if (rawMeta) metaRef.current = { lastModified: 0, dirty: false, ...JSON.parse(rawMeta) };
      } catch {}
      // Remember-me prefs + audio prefs + remembered email prefill
      let rememberPref = true;
      try {
        rememberPref = localStorage.getItem(REMEMBER_PREF_KEY) !== "0";
        const savedEmail = localStorage.getItem(REMEMBERED_EMAIL_KEY);
        if (savedEmail) setEmail(savedEmail);
        const sfxPref = localStorage.getItem("solo-sfx") !== "0";
        setSfxOn(sfxPref); setSfxEnabled(sfxPref);
        if (localStorage.getItem("solo-music") === "1") setMusicOn(true);
        setNotifEmergency(localStorage.getItem("solo-notif-emergency") !== "0");
        setNotifDaily(localStorage.getItem("solo-notif-daily") === "1");
        setDailyTime(localStorage.getItem("solo-notif-daily-time") || "08:00");
      } catch {}
      setRemember(rememberPref); rememberRef.current = rememberPref;
      try {
        const stored = await listTracks();
        const restored = stored.slice(0, 3).map((tr) => ({ id: tr.id, name: tr.name, size: tr.size, url: URL.createObjectURL(tr.blob) }));
        setTracks(restored); tracksRef.current = restored;
      } catch {}
      setOnline(navigator.onLine);
      // Cached session fallback: a previously signed-in device must open
      // offline with its local record, never get locked out.
      const cachedUser = (() => {
        try {
          const raw = localStorage.getItem("solo-levelling-auth") || sessionStorage.getItem("solo-levelling-auth");
          if (!raw) return null;
          const parsed = JSON.parse(raw);
          return parsed?.user ?? parsed?.currentSession?.user ?? null;
        } catch { return null; }
      })();
      const client = getSupabase(rememberPref);
      let sessionUser: any = null;
      if (client && navigator.onLine) {
        // The live session may sit in either storage backend; check both
        // so sync runs through the client that actually holds the token.
        for (const c of [client, getSupabase(!rememberPref)]) {
          if (!c || sessionUser) continue;
          try {
            const { data } = await withTimeout<any>(c.auth.getSession(), 8000);
            if (data.session?.user) {
              sessionUser = data.session.user;
              rememberRef.current = c === getSupabase(false) ? false : true;
              setRemember(rememberRef.current);
            }
          } catch {}
        }
      }
      const effectiveUser = sessionUser ?? cachedUser;
      if (effectiveUser) { setUser(effectiveUser); userRef.current = effectiveUser; }
      for (const c of [getSupabase(true), getSupabase(false)]) {
        if (!c) continue;
        c.auth.onAuthStateChange((_e, session) => {
          setUser(session?.user ?? null);
          userRef.current = session?.user ?? null;
          if (session?.user && navigator.onLine) setTimeout(() => { syncNow(); }, 300);
          if (!session?.user && !userRef.current) setSyncStatus("local");
        });
      }
      if (st) { setS(st); stateRef.current = st; }
      if (client && effectiveUser && navigator.onLine) {
        // Newer state wins (local lastModified vs cloud updated_at).
        await syncNow();
      } else if (st) {
        const { state: rolled, changed } = applyRollover(st);
        setS(rolled);
        stateRef.current = rolled;
        if (changed) {
          metaRef.current = {
            lastModified: Math.max(Date.now(), metaRef.current.lastModified + 1),
            dirty: true,
            userId: effectiveUser?.id ?? metaRef.current.userId,
          };
        }
        saveLocal(rolled);
        setSyncStatus(!navigator.onLine ? "offline" : effectiveUser ? "pending" : "local");
      } else {
        setSyncStatus(!navigator.onLine ? "offline" : "local");
      }
      setLoaded(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* ---- online/offline + reconnect sync ---- */
  useEffect(() => {
    const onOnline = () => { setOnline(true); syncNow(); };
    const onOffline = () => { setOnline(false); setSyncStatus("offline"); };
    const onVisible = () => { if (document.visibilityState === "visible" && navigator.onLine) syncNow(); };
    setOnline(navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
    const retry = setInterval(() => {
      if (navigator.onLine && metaRef.current.dirty && userRef.current) syncNow();
    }, 60000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(retry);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* ---- keyboard shortcuts 1-6 + autoplay-safe music resume ---- */
  useEffect(() => {
    const tabs = ["home", "quests", "inventory", "shop", "monsters", "progress"];
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
      const idx = ["1", "2", "3", "4", "5", "6"].indexOf(e.key);
      if (idx >= 0) { setTab(tabs[idx]); sfx("click"); }
    };
    const resumeMusic = () => {
      try {
        if (localStorage.getItem("solo-music") === "1") {
          if (tracksRef.current.length > 0) playRandomTrack();
          else setMusic(true);
        }
      } catch {}
      window.removeEventListener("pointerdown", resumeMusic);
      window.removeEventListener("keydown", resumeMusic);
    };
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((reg) => reg.update()).catch(() => {});
    if ("Notification" in window) setNotifPerm(Notification.permission);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", resumeMusic);
    window.addEventListener("keydown", resumeMusic);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", resumeMusic); window.removeEventListener("keydown", resumeMusic); };
  }, []);
  async function fireNotification(title: string, body: string, tag: string) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      if (reg) await reg.showNotification(title, { body, tag, icon: "/icon.svg", badge: "/icon.svg" });
      else new Notification(title, { body, tag, icon: "/icon.svg" });
    } catch { try { new Notification(title, { body, tag }); } catch {} }
  }
  async function enableNotifications() {
    if (!("Notification" in window)) { showToast("NOTIFICATIONS NOT SUPPORTED IN THIS BROWSER."); return; }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted") {
      sfx("open");
      await fireNotification("⚔️ THE SYSTEM", "Notifications enabled, Player. Emergency quests will not escape you.", "solo-welcome");
      showToast("🔔 NOTIFICATIONS ENABLED");
    } else showToast("NOTIFICATIONS BLOCKED — ENABLE THEM IN BROWSER SITE SETTINGS.");
  }
  /* Reminder scheduler: checks every 30s while the app is open.
     Emergency spawn, 2h-before-midnight and 30-min-before-midnight warnings,
     plus an optional daily quest reminder at the chosen IST time. */
  stateRef.current = s;
  useEffect(() => {
    const check = () => {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      const st = stateRef.current;
      if (!st.awakened) return;
      const now = new Date();
      const ist = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
      const [hh, mm] = ist.split(":").map(Number);
      const mins = hh * 60 + mm;
      const date = istDate(now);
      const once = (key: string, title: string, body: string) => {
        try {
          if (localStorage.getItem(key) === date) return;
          localStorage.setItem(key, date);
        } catch {}
        fireNotification(title, body, key);
      };
      const emgHour = 9 + Math.floor(seedRand(date + "hour")() * 11);
      const emg = pick(EMERGENCY, date + "emg");
      if (notifEmergency && st.emergencyDone !== date) {
        if (mins >= emgHour * 60) once("solo-notif-emg-spawn", "🚨 EMERGENCY QUEST", `${emg.title} — ${emg.desc} Deadline: midnight IST.`);
        if (mins >= 22 * 60) once("solo-notif-emg-2h", "🚨 EMERGENCY QUEST — 2 HOURS LEFT", `${emg.title} expires at midnight IST, Player.`);
        if (mins >= 23 * 60 + 30) once("solo-notif-emg-30m", "⚠️ 30 MINUTES TO PENALTY", `${emg.title} — finish it now or face the penalty quest.`);
      }
      if (notifDaily) {
        const [dh, dm] = dailyTime.split(":").map(Number);
        if (mins >= dh * 60 + dm && mins < dh * 60 + dm + 60)
          once("solo-notif-daily-sent", "⚔️ DAILY QUESTS ISSUED", `New quests await, Player. Daily cleared so far: ${st.doneDaily.length}. ARISE.`);
      }
    };
    check();
    const id = setInterval(check, 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifEmergency, notifDaily, dailyTime]);
  function ensureAudio(): HTMLAudioElement {
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = "auto";
      a.addEventListener("ended", () => { playRandomTrack(nowPlayingRef.current); });
      a.addEventListener("error", () => { showToast("⚠️ THAT TRACK COULD NOT PLAY, PLAYER. TRY ANOTHER FILE."); });
      audioRef.current = a;
    }
    return audioRef.current;
  }
  function playRandomTrack(excludeId = "") {
    const pool = tracksRef.current;
    if (pool.length === 0) return;
    const choices = pool.length > 1 ? pool.filter((tr) => tr.id !== excludeId) : pool;
    const pickTrack = choices[Math.floor(Math.random() * choices.length)];
    const a = ensureAudio();
    a.src = pickTrack.url;
    a.volume = 1; /* full app volume — device buttons control loudness */
    nowPlayingRef.current = pickTrack.id;
    setNowPlaying(pickTrack.id);
    a.play().catch(() => { showToast("🎵 TAP MUSIC ON TO START YOUR SONG, PLAYER."); });
  }
  function toggleMusic() {
    const next = !musicOn; setMusicOn(next);
    try { localStorage.setItem("solo-music", next ? "1" : "0"); } catch {}
    if (tracksRef.current.length > 0) {
      setMusic(false); // custom songs replace the System theme
      const a = ensureAudio();
      if (next) {
        if (a.src && nowPlayingRef.current) a.play().catch(() => playRandomTrack());
        else playRandomTrack();
        showToast("🎵 YOUR SONG: ON — SHUFFLE MODE, PLAYER.");
      } else a.pause();
    } else {
      setMusic(next);
      if (next) showToast("🎵 SYSTEM THEME: ON — CONQUER, PLAYER.");
    }
  }
  async function uploadSongs(files: FileList | null) {
    if (!files || files.length === 0) return;
    const MAX_TRACKS = 3, MAX_BYTES = 30 * 1024 * 1024;
    let current = [...tracksRef.current];
    let added = 0;
    for (const file of Array.from(files)) {
      if (current.length >= MAX_TRACKS) { showToast("🎵 TRACK LIST FULL — MAX 3 SONGS, PLAYER. REMOVE ONE FIRST."); break; }
      const looksAudio = file.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|oga|aac|flac|webm)$/i.test(file.name);
      if (!looksAudio) { showToast(`⚠️ "${file.name}" IS NOT AN AUDIO FILE, PLAYER.`); continue; }
      if (file.size > MAX_BYTES) { showToast(`⚠️ "${file.name}" IS OVER 30MB, PLAYER. PICK A SMALLER FILE.`); continue; }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      try {
        await putTrack({ id, name: file.name, type: file.type, size: file.size, blob: file, addedAt: Date.now() + added });
      } catch { showToast("⚠️ COULD NOT SAVE THAT SONG ON THIS DEVICE, PLAYER."); continue; }
      current = [...current, { id, name: file.name, size: file.size, url: URL.createObjectURL(file) }];
      added++;
    }
    if (added > 0) {
      setTracks(current); tracksRef.current = current;
      sfx("open");
      showToast(`🎵 ${added} SONG${added > 1 ? "S" : ""} ADDED (${current.length}/3). SHUFFLE READY, PLAYER.`);
      if (musicOn) { setMusic(false); playRandomTrack(); }
    }
  }
  async function removeSong(id: string) {
    const target = tracksRef.current.find((tr) => tr.id === id);
    try { await deleteTrack(id); } catch {}
    const next = tracksRef.current.filter((tr) => tr.id !== id);
    if (target) URL.revokeObjectURL(target.url);
    setTracks(next); tracksRef.current = next;
    if (nowPlayingRef.current === id) {
      nowPlayingRef.current = ""; setNowPlaying("");
      if (audioRef.current) { audioRef.current.pause(); audioRef.current.removeAttribute("src"); }
      if (musicOn && next.length > 0) playRandomTrack();
      else if (musicOn) setMusic(true);
    }
    showToast(next.length === 0 ? "🎵 CUSTOM SONGS REMOVED — SYSTEM THEME RESTORED." : "🎵 SONG REMOVED, PLAYER.");
  }
  async function clearSongs() {
    try { await clearTracks(); } catch {}
    tracksRef.current.forEach((tr) => URL.revokeObjectURL(tr.url));
    setTracks([]); tracksRef.current = [];
    nowPlayingRef.current = ""; setNowPlaying("");
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.removeAttribute("src"); }
    if (musicOn) setMusic(true);
    showToast("🎵 ALL CUSTOM SONGS REMOVED — SYSTEM THEME RESTORED.");
  }
  const pfpInputRef = useRef<HTMLInputElement>(null);
  async function changeDashboardPhoto(file?: File | null) {
    if (!file) return;
    try {
      const img = await processPfpFile(file);
      persist({ ...s, avatarImage: img });
      showToast("📸 PROFILE PICTURE UPDATED. Synced to all devices.");
    } catch (e: any) { showToast("⚠️ " + (e?.message || "Invalid image.")); }
    if (pfpInputRef.current) pfpInputRef.current.value = "";
  }
  function toggleSfx() {
    const next = !sfxOn; setSfxOn(next); setSfxEnabled(next);
    try { localStorage.setItem("solo-sfx", next ? "1" : "0"); } catch {}
    if (next) sfx("open");
  }
  function claimDailyBonus() {
    if (s.lastLoginBonus === today) return;
    const { next, exp, gold } = grant({ ...s, lastLoginBonus: today }, 30, 50);
    persist(next); setBurstKey(Date.now()); sfx("coin");
    showToast(`🎁 DAILY LOGIN BONUS · +${exp} EXP · +${gold} GOLD`);
  }
  /* ---- actions ---- */
  function completeQuest(q: Quest, kind: string, fraction = 1) {
    if (s.penalty && q.id !== "penalty") { showToast("⚠️ PENALTY QUEST ACTIVE — clear it first, Player."); return; }
    const doneList = kind === "daily" ? s.doneDaily : kind === "weekly" ? s.doneWeekly : s.doneMonthly;
    if (doneList.includes(q.id)) return;
    const base = { ...s };
    if (kind === "daily") base.doneDaily = [...s.doneDaily, q.id];
    if (kind === "weekly") base.doneWeekly = [...s.doneWeekly, q.id];
    if (kind === "monthly") base.doneMonthly = [...s.doneMonthly, q.id];
    let exp = Math.round(q.exp * fraction), gold = Math.round(q.gold * fraction);
    if (kind === "daily" && base.doneDaily.length === daily.length) { exp += 50; gold += 50; }
    if (kind === "monthly") addItem(base as State, { id: "box", name: "Random Reward Box", icon: "🎁", rarity: "epic", desc: "Open for a beneficial surprise.", kind: "box", sell: 35 });
    const { next, exp: e2, gold: g2 } = grant(base, exp, gold, q.stat);
    logHistory(next, 0, 0, kind === "daily" ? 1 : 0);
    next.fatigue = Math.min(100, next.fatigue + (q.stat === "STR" ? 12 : 5));
    persist(next); setBurstKey(Date.now()); sfx("quest");
    showToast(`QUEST COMPLETE · +${e2} EXP · +${g2} GOLD`);
  }
  function completeEmergency() {
    const { next, exp, gold } = grant({ ...s, emergencyDone: today }, emergency.exp, emergency.gold, emergency.stat);
    persist(next); setBurstKey(Date.now()); sfx("quest"); showToast(`🚨 EMERGENCY QUEST CLEARED · +${exp} EXP · +${gold} GOLD`);
  }
  function clearPenalty() {
    const { next } = grant({ ...s, penalty: false }, 0, 0);
    persist(next); showToast("PENALTY CLEARED. Do not repeat it, Player.");
  }
  function completeFlute() {
    const stage = FLUTE[s.fluteStage]; if (!stage) return;
    const base = { ...s, fluteStage: s.fluteStage + 1 };
    addItem(base as State, { id: "box", name: "Random Reward Box", icon: "🎁", rarity: s.fluteStage === 6 ? "legendary" : "epic", desc: "Flute side-quest reward.", kind: "box", sell: 35 });
    if (s.fluteStage === 6) {
      base.titles = [...s.titles, "Bansuri Bard"];
      addItem(base as State, { id: "bansuri", name: "Krishna's Bansuri", icon: "🪈", rarity: "legendary", desc: "Equipment: +15% AGI EXP.", kind: "equipment", sell: 300 });
    }
    const { next, exp } = grant(base, stage.exp, 100, "AGI");
    persist(next); setBurstKey(Date.now()); sfx("quest"); showToast(`🎵 SIDE QUEST: ${stage.title} · +${exp} EXP`);
  }
  function openBox() {
    const inv = s.inventory.map((i) => ({ ...i }));
    const box = inv.find((i) => i.id === "box" && i.qty > 0); if (!box) return;
    box.qty -= 1;
    const rewards: Omit<Item, "qty">[] = [
      { id: "focus", name: "Focus Potion", icon: "🧪", rarity: "rare", desc: "Double INT quest EXP for 24h.", kind: "consumable", sell: 20 },
      { id: "expboost", name: "EXP Boost", icon: "⚡", rarity: "rare", desc: "+50% all EXP for 24h.", kind: "consumable", sell: 25 },
      { id: "shield", name: "Penalty Shield", icon: "🛡️", rarity: "epic", desc: "Blocks one penalty / protects streak.", kind: "consumable", sell: 40 },
      { id: "rest", name: "Rest Token", icon: "🌙", rarity: "rare", desc: "One guilt-free rest day, streak safe.", kind: "consumable", sell: 30 },
      { id: "elixir", name: "Recovery Elixir", icon: "💚", rarity: "rare", desc: "Fatigue reset, HP/MP restored.", kind: "consumable", sell: 20 },
      { id: "essence", name: "Shadow Essence", icon: "🌑", rarity: "epic", desc: "10 = extract a bonus shadow early.", kind: "material", sell: 60 },
      { id: "gloves", name: "Hunter's Gloves", icon: "🧤", rarity: "rare", desc: "Equipment: +5% EXP.", kind: "equipment", sell: 60 },
    ];
    const roll = Math.random();
    if (roll < 0.18) {
      const coins = 50 + Math.floor(Math.random() * 100);
      const { next } = grant({ ...s, inventory: inv.filter((i) => i.qty > 0) }, 0, coins);
      persist(next); setBurstKey(Date.now()); sfx("coin"); showToast(`🎁 BOX OPENED · +${coins} GOLD COINS`); return;
    }
    const reward = rewards[Math.floor(Math.random() * rewards.length)];
    const base = { ...s, inventory: inv.filter((i) => i.qty > 0) };
    addItem(base as State, reward);
    persist(base); setBurstKey(Date.now()); sfx("open"); showToast(`🎁 BOX OPENED · ${reward.icon} ${reward.name}`);
  }
  function useItem(item: Item) {
    const inv = s.inventory.map((i) => ({ ...i }));
    const it = inv.find((i) => i.id === item.id); if (!it) return;
    if (item.kind === "equipment") { it.equipped = !it.equipped; persist({ ...s, inventory: inv }); showToast(it.equipped ? `EQUIPPED ${item.name}` : `UNEQUIPPED ${item.name}`); return; }
    if (item.id === "box") { openBox(); return; }
    it.qty -= 1;
    const next: State = { ...s, inventory: inv.filter((i) => i.qty > 0) };
    if (item.id === "focus") next.focusUntil = today;
    if (item.id === "expboost") next.expBoostUntil = today;
    if (item.id === "elixir") { next.fatigue = 0; next.hp = 100; next.mp = 100; }
    if (item.id === "shield" || item.id === "rest") { next.penalty = false; }
    persist(next); showToast(`USED ${item.icon} ${item.name}`);
  }
  function buy(item: Omit<Item, "qty">) {
    const price = PRICES[item.id] || 100;
    if (s.gold < price) { showToast("NOT ENOUGH GOLD, PLAYER."); return; }
    const base = { ...s, gold: s.gold - price, inventory: s.inventory.map((i) => ({ ...i })) };
    addItem(base as State, item);
    persist(base); sfx("coin"); showToast(`PURCHASED ${item.icon} ${item.name} · -${price} GOLD`);
  }
  function sell(item: Item) {
    const inv = s.inventory.map((i) => ({ ...i }));
    const it = inv.find((i) => i.id === item.id); if (!it) return;
    it.qty -= 1;
    persist({ ...s, gold: s.gold + item.sell, inventory: inv.filter((i) => i.qty > 0) });
    showToast(`SOLD ${item.name} · +${item.sell} GOLD`);
  }
  function redeem(r: any) {
    if (s.gold < r.price) { showToast("NOT ENOUGH GOLD, PLAYER."); return; }
    persist({ ...s, gold: s.gold - r.price, redeemed: [...s.redeemed, `${r.name} · ${today}`] });
    showToast(`🎉 REDEEMED: ${r.name}. Enjoy it guilt-free, Player.`);
  }
  function allocate(stat: Stat) {
    if (s.statPoints <= 0) return;
    persist({ ...s, statPoints: s.statPoints - 1, stats: { ...s.stats, [stat]: s.stats[stat] + 1 } });
  }
  function fight(m: any) {
    if (s.level < m.minLvl) { showToast(`LOCKED — REACH LV.${m.minLvl} FIRST.`); return; }
    if (s.mp < 20) { showToast("NOT ENOUGH MP. Rest, Player."); return; }
    if (!m.boss && s.fightsToday >= 5) { showToast("DAILY FIGHT LIMIT REACHED."); return; }
    if (m.boss && s.bossWeek === wk + m.id) { showToast("BOSS ON COOLDOWN THIS WEEK."); return; }
    const power = s.stats.STR + s.stats.AGI + s.stats.INT + s.stats.VIT + (s.level >= 10 ? 5 : 0);
    let php = 80 + s.stats.VIT * 4, mhp = m.hp;
    const log: string[] = [`⚔️ ${m.icon} ${m.name} appeared! HP ${m.hp} · ATK ${m.atk} · DEF ${m.def}`];
    let turn = 0;
    while (php > 0 && mhp > 0 && turn < 30) {
      turn++;
      const dmg = Math.max(3, Math.round(power * (0.55 + Math.random() * 0.5)) - m.def);
      const crit = Math.random() < 0.15;
      mhp -= crit ? dmg * 2 : dmg;
      log.push(`Turn ${turn}: You strike for ${crit ? dmg * 2 + " CRITICAL" : dmg}. ${m.name} HP ${Math.max(0, mhp)}`);
      if (mhp <= 0) break;
      const mdmg = Math.max(2, m.atk + Math.floor(Math.random() * 8) - Math.floor(s.stats.VIT / 3));
      php -= mdmg;
      log.push(`${m.name} hits you for ${mdmg}. Your HP ${Math.max(0, php)}`);
    }
    const won = mhp <= 0;
    setBattle({ m, log: [], php, mhp: Math.max(0, mhp), over: false });
    log.forEach((line, i) => setTimeout(() => { if (i > 0) sfx(line.includes("CRITICAL") ? "crit" : "hit"); setBattle((b) => b ? { ...b, log: [...b.log, line], over: i === log.length - 1 } : b); }, 450 * (i + 1)));
    setTimeout(() => {
      const base: State = { ...s, mp: s.mp - 20, fatigue: Math.min(100, s.fatigue + 15), fightsToday: s.fightsToday + (m.boss ? 0 : 1), bossWeek: m.boss ? wk + m.id : s.bossWeek, wins: s.wins + (won ? 1 : 0), losses: s.losses + (won ? 0 : 1), inventory: s.inventory.map((i) => ({ ...i })) };
      if (won) {
        addItem(base, { id: "drop-" + m.id, name: m.drop, icon: "💎", rarity: m.boss ? "epic" : "rare", desc: `Dropped by ${m.name}. Sell in Shop.`, kind: "material", sell: Math.round(m.gold * 0.8) });
        if (Math.random() < 0.25) addItem(base, { id: "essence", name: "Shadow Essence", icon: "🌑", rarity: "epic", desc: "10 = extract a bonus shadow early.", kind: "material", sell: 60 });
        const { next, exp, gold } = grant(base, m.exp, m.gold, "STR");
        persist(next); setBurstKey(Date.now()); sfx("levelup"); showToast(`🏆 VICTORY · +${exp} EXP · +${gold} GOLD · DROP: ${m.drop}`);
      } else {
        base.hp = Math.max(20, s.hp - 30);
        persist(base); sfx("error"); showToast("DEFEATED. Fatigue rises — but no EXP lost. Rise again, Player.");
      }
    }, 450 * (log.length + 1));
  }
  async function signOut() {
    const c = getSupabase(rememberRef.current);
    if (user?.email) setEmail(user.email);
    try { await c?.auth.signOut(); } catch {}
    try { localStorage.removeItem("solo-levelling-auth"); sessionStorage.removeItem("solo-levelling-auth"); } catch {}
    setUser(null); userRef.current = null; setSyncStatus("local"); sfx("click");
    showToast("SIGNED OUT. Email remembered for easy re-login.");
  }
  function scrollToLogin() {
    if (s.awakened && tab !== "home") setTab("home");
    setTimeout(() => {
      document.getElementById("player-login")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("player-login-email")?.focus({ preventScroll: true });
    }, 80);
  }
  async function auth(mode: string) {
    const client = getSupabase(remember);
    if (!client) return;
    if (!email.trim() || !password) { sfx("error"); showToast("⚠️ ENTER EMAIL AND PASSWORD, PLAYER."); return; }
    rememberRef.current = remember;
    try {
      localStorage.setItem(REMEMBER_PREF_KEY, remember ? "1" : "0");
      if (remember && email.trim()) localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
      if (!remember) localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    } catch {}
    if (!navigator.onLine) { sfx("error"); showToast("📴 OFFLINE — sign-in needs internet once. Your local record still works."); return; }
    // Clear any stale session in the other storage so it cannot resurrect.
    try { (remember ? sessionStorage : localStorage).removeItem("solo-levelling-auth"); } catch {}
    // Confirmation links must return to the site the Player registered from
    // (production, preview, or localhost dev) — never Supabase's Site URL
    // default, which points at localhost and dead-ends on phones.
    const emailRedirectTo = typeof window !== "undefined" ? window.location.origin : undefined;
    const { data, error } = mode === "up"
      ? await client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo } })
      : await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) { sfx("error"); showToast("⚠️ " + error.message); return; }
    if (mode === "up" && !data.session) {
      sfx("open");
      showToast("📧 ACCOUNT CREATED — CHECK YOUR EMAIL, TAP THE CONFIRM LINK, THEN SIGN IN HERE.");
      return;
    }
    if (data.user) {
      setUser(data.user); userRef.current = data.user; sfx("open"); setBurstKey(Date.now());
      await syncNow(client);
      showToast(stateRef.current.awakened
        ? "☁️ PLAYER RECORD LOADED. Welcome back, Player."
        : "☁️ SIGNED IN. Complete your Awakening — progress will sync to every device.");
    } else showToast("CHECK YOUR EMAIL TO CONFIRM, PLAYER.");
  }
  const doneCount = s.doneDaily.length;
  const systemMsg = s.penalty
    ? "⚠️ PENALTY QUEST ACTIVE. Your laziness has been recorded, Player. Clear it."
    : doneCount === daily.length
      ? "The System acknowledges your growth, Player. All quests cleared. Rest is earned."
      : doneCount >= 4
        ? "Good. Momentum detected. Finish the day strong, Player."
        : istHour() >= 20
          ? "Player, the day is ending and quests remain. Your future self is watching."
          : "A new day. New quests. The Weakest Hunter becomes the Monarch one day at a time.";
  const syncLabel = !online
    ? "📴 OFFLINE — SAVED ON DEVICE"
    : syncStatus === "syncing" ? "🔄 SYNCING…"
    : syncStatus === "pending" ? "💾 SAVED — SYNCING…"
    : syncStatus === "error" ? `⚠️ SYNC PAUSED — ${syncError || "cloud unreachable"}`
    : syncStatus === "auth" ? "🔐 SESSION EXPIRED"
    : syncStatus === "synced" ? "✅ SYNCED"
    : supabaseConfigured ? "💾 LOCAL SAVE"
    : "💾 SIMULATION MODE";
  const loginPanel = (
    <div className="panel login-panel" id="player-login">
      <p className="sys">☁️ Cloud Record</p>
      <h2>RETURNING PLAYER?</h2>
      <p className="small muted">Sign in to load your record on this device — same account on laptop, mobile and web, one shared progress. New here? Register once, confirm your email, then sign in.</p>
      <label>Email</label>
      <input id="player-login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="hunter@example.com" />
      <label>Password</label>
      <div className="pw-wrap">
        <input type={showPw ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="min 8 chars"
          onKeyDown={(e) => { if (e.key === "Enter") auth("in"); }} />
        <button type="button" className="pw-eye" onClick={() => setShowPw(!showPw)}
          aria-label={showPw ? "Hide password" : "Show password"} aria-pressed={showPw} title={showPw ? "Hide password" : "Show password"}>
          {showPw ? "🙈" : "👁️"}
        </button>
      </div>
      <label className="remember-row">
        <input type="checkbox" checked={remember} onChange={(e) => { setRemember(e.target.checked); rememberRef.current = e.target.checked; try { localStorage.setItem(REMEMBER_PREF_KEY, e.target.checked ? "1" : "0"); } catch {} }} />
        <span className="remember-box" aria-hidden="true">{remember ? "✓" : ""}</span>
        Remember me — stay signed in on this device
      </label>
      <p className="muted small">{remember ? "Session persists after closing the browser; email is remembered for easy re-login." : "Session-only: you will be signed out when this browser closes."} Sign-in needs internet once; after that this device works offline and syncs on reconnect.</p>
      <div className="row"><button className="btn gold" onClick={() => auth("in")}>☁️ Sign In — Load My Record</button><button className="btn ghost" onClick={() => auth("up")}>Register</button></div>
    </div>
  );
  if (!loaded) return <main><p className="sys">&gt;_ SYSTEM INITIALIZATION…</p></main>;
  return (
    <div className={theme}>
      {Array.from({ length: Math.min(46, 12 + s.level) }).map((_, i) => <span key={i} className="particle" style={{ left: `${(i * 71) % 100}%`, animationDelay: `${(i % 14) * 0.7}s`, animationDuration: `${Math.max(4.5, 10 - s.level * 0.05)}s`, width: 3 + (i % 3) + (s.level >= 50 ? 2 : 0), height: 3 + (i % 3) + (s.level >= 50 ? 2 : 0), opacity: 0.35 + Math.min(0.6, s.level / 120) }} />)}
      <div className="scan-sweep" aria-hidden="true" />
      <Burst burstKey={burstKey} />
      {toast && <div className="toast">{toast}</div>}
      {levelUp > 0 && (
        <div className="modal cinematic" onClick={() => setLevelUp(0)}>
          <div className="rays" aria-hidden="true" />
          <div className="panel levelup-panel">
            <p className="sys">System Notification</p>
            <div className="levelup">LEVEL UP!</div>
            <h2>LV.{levelUp} · {rankOf(levelUp).rank}-RANK · {rankOf(levelUp).title}</h2>
            <p>+3 stat points · +1 Random Reward Box · HP/MP restored</p>
            {SHADOWS.filter((sh) => sh.lvl === levelUp).map((sh) => <p key={sh.name}>{sh.icon} SHADOW UNLOCKED: {sh.name} ({sh.bonus})</p>)}
            <button className="btn gold">{levelUp >= 50 ? "ARISE" : "ACCEPT"}</button>
          </div>
        </div>
      )}
      <main>
        <p className="sys">&gt;_ THE SYSTEM // PLAYER HUD {supabaseConfigured ? (user ? "· CLOUD RECORD LINKED" : "· CLOUD AVAILABLE") : "· SIMULATION MODE — DATA STAYS IN THIS BROWSER"}</p>
        <div className={"syncbar " + (!online ? "offline" : syncStatus)} role="status" aria-live="polite">
          <span className="sync-dot" aria-hidden="true" />
          <span>{syncLabel}</span>
          {online && user && (syncStatus === "error" || syncStatus === "pending") && (
            <button className="btn gold small-btn" onClick={() => { retryAttempt.current = 0; syncNow(); }}>↻ RETRY SYNC</button>
          )}
          {online && syncStatus === "auth" && (
            <button className="btn gold small-btn" onClick={scrollToLogin}>SIGN IN</button>
          )}
        </div>
        {/* Buttons only — no detail panels, no volume bar.
            Music runs at full app volume; device buttons set loudness. */}
        <div className="controlbar" role="group" aria-label="System controls">
          {supabaseConfigured && !user && (
            <button className="btn gold small-btn" onClick={scrollToLogin}>☁️ SIGN IN</button>
          )}
          <button className={"btn ghost small-btn" + (musicOn ? " glow-on" : "")} onClick={toggleMusic} aria-pressed={musicOn}>
            {musicOn ? "🎵 MUSIC ON" : "🎵 MUSIC OFF"}
          </button>
          <button className="btn ghost small-btn" onClick={toggleSfx} aria-pressed={sfxOn}>{sfxOn ? "🔊 SFX ON" : "🔇 SFX OFF"}</button>
          <label className="btn ghost small-btn" style={{ cursor: "pointer" }}>
            🎧 UPLOAD YOUR SONG ({tracks.length}/3)
            <input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac" multiple hidden
              onChange={(e) => { uploadSongs(e.target.files); e.target.value = ""; }} />
          </label>
          {tracks.length > 0 && (
            <button className="btn ghost small-btn" onClick={() => { if (!musicOn) toggleMusic(); else playRandomTrack(nowPlayingRef.current); }}>⏭️ NEXT (RANDOM)</button>
          )}
          {tracks.length > 0 && <button className="btn ghost small-btn" onClick={clearSongs}>REMOVE ALL</button>}
          {tracks.map((tr) => (
            <span key={tr.id} className="track-chip">
              {tr.id === nowPlaying && musicOn ? "▶️" : "🎵"} {tr.name}
              <button className="track-x" onClick={() => removeSong(tr.id)} aria-label={`Remove ${tr.name}`}>✕</button>
            </span>
          ))}
        </div>
        {!s.awakened ? (
          <>
            {supabaseConfigured && !user && loginPanel}
            {supabaseConfigured && user && (
              <div className="panel login-panel"><p className="sys">☁️ Cloud Record Linked</p>
              <p className="small">Signed in. Complete your Awakening below, Player.</p></div>
            )}
            <Onboarding s={s} onError={showToast} onDone={(next: State) => { persist({ ...next, awakened: true, lastDate: today, weekKey: wk, monthKey: mk }); showToast("⚔️ AWAKENING COMPLETE. Welcome, Player."); }} />
          </>
        ) : (
          <div key={tab} className="page-enter">
            {tab === "home" && (
              <>
                <div className="spread"><h1 className="home-title">
                  <button type="button" className="pfp-tap" onClick={() => pfpInputRef.current?.click()}
                    aria-label="Change profile photo" title="Tap to change photo">
                    <AvatarView image={s.avatarImage} emoji={s.avatar} size={64} />
                    <span className="pfp-cam" aria-hidden="true">📸</span>
                  </button>
                  <input ref={pfpInputRef} type="file" accept="image/*" className="pfp-input" aria-label="Upload profile picture"
                    onChange={(e) => changeDashboardPhoto(e.target.files?.[0])} />
                  {s.name}</h1><span className="badge gold">🪙 <CountUp value={s.gold} /> GOLD</span></div>
                <p className="sys">{rank}-RANK · {title} · 🔥 {s.streak} DAY STREAK · {today} (Asia/Kolkata)</p>
                <div className="panel" style={{ textAlign: "center" }}>
                  <div className="diamond"><div><span className="sys">LEVEL</span><b>{s.level}</b></div></div>
                  <p>EXP <CountUp value={s.exp} /> / {expNeed(s.level)}</p>
                  <div className="bar"><i style={{ width: `${Math.min(100, (s.exp / expNeed(s.level)) * 100)}%` }} /></div>
                  <div className="grid" style={{ marginTop: 14, textAlign: "left" }}>
                    <div>HP {s.hp}/100<div className="bar hp"><i style={{ width: s.hp + "%" }} /></div></div>
                    <div>MP {s.mp}/100<div className="bar mp"><i style={{ width: s.mp + "%" }} /></div></div>
                    <div>{s.level >= 100 ? "Black Heart" : "Fatigue"} {s.fatigue}/100<div className="bar fatigue"><i style={{ width: s.fatigue + "%" }} /></div></div>
                  </div>
                </div>
                {s.lastLoginBonus !== today && (
                  <div className="panel bonus-panel">
                    <p className="sys">🎁 Daily Login Bonus</p>
                    <h2>THE SYSTEM REWARDS YOUR RETURN</h2>
                    <p className="muted">Claim +30 EXP · +50 GOLD for showing up today, Player.</p>
                    <button className="btn gold claim-btn" onClick={claimDailyBonus}>🎁 CLAIM BONUS</button>
                  </div>
                )}
                <div className="panel"><p className="sys">&gt;_ System Message</p><p>{systemMsg}</p>
                  <p className="muted small">Daily quests: {doneCount}/{daily.length} · Emergency quest spawns ~{emergencyHour}:00 IST · Calibration: {s.calibration}</p>
                  <div className="row">
                    <button className="btn" onClick={() => setTab("quests")}>{s.level >= 50 ? "ARISE — VIEW QUESTS" : "ACCEPT QUEST"}</button>
<button className="btn ghost" onClick={enableNotifications}>🔔 {notifPerm === "granted" ? "Alerts On" : "Enable Alerts"}</button>
                  </div>
                </div>
                <div className="panel notif-panel">
                  <p className="sys">🔔 System Notifications · Permission: {notifPerm}</p>
                  <h2>EMERGENCY QUEST ALERTS</h2>
                  <p className="muted small">
                    Get alerted when an emergency quest spawns, again 2 hours and 30 minutes before the midnight IST deadline,
                    plus an optional daily quest reminder. Honest note: alerts fire while the app (or installed PWA) is open —
                    true closed-app push needs a push server, which is a future upgrade. Install tip: browser menu → “Add to Home Screen”.
                  </p>
                  <div className="row">
                    <button className="btn gold" onClick={enableNotifications}>
                      {notifPerm === "granted" ? "🔔 Notifications Enabled" : notifPerm === "denied" ? "🔕 Blocked — check site settings" : "🔔 Enable Notifications"}
                    </button>
                    <label className="remember-row">
                      <input type="checkbox" checked={notifEmergency} onChange={(e) => { setNotifEmergency(e.target.checked); try { localStorage.setItem("solo-notif-emergency", e.target.checked ? "1" : "0"); } catch {} }} />
                      <span className="remember-box" aria-hidden="true">{notifEmergency ? "✓" : ""}</span> Emergency quest alerts
                    </label>
                    <label className="remember-row">
                      <input type="checkbox" checked={notifDaily} onChange={(e) => { setNotifDaily(e.target.checked); try { localStorage.setItem("solo-notif-daily", e.target.checked ? "1" : "0"); } catch {} }} />
                      <span className="remember-box" aria-hidden="true">{notifDaily ? "✓" : ""}</span> Daily quest reminder
                    </label>
                    <label className="vol-label">AT (IST)
                      <input type="time" value={dailyTime} style={{ width: 130, margin: 0 }}
                        onChange={(e) => { setDailyTime(e.target.value); try { localStorage.setItem("solo-notif-daily-time", e.target.value); } catch {} }} />
                    </label>
                  </div>
                </div>
                {/* ===== STATS compartment ===== */}
                <section className="panel compartment" aria-label="Stats">
                  <div className="compartment-head">
                    <h2>⚔️ STATS</h2>
                    <div className={"points-in-hand" + (s.statPoints > 0 ? " has-points" : "")}>
                      ✨ STAT POINTS IN HAND: <b>{s.statPoints}</b>
                    </div>
                  </div>
                  <div className="stats-grid">
                    {(Object.keys(s.stats) as Stat[]).map((k) => (
                      <div className="statrow" key={k}>
                        <b>{k}{k === "CHA" && s.level < 10 ? " 🔒" : ""}</b>
                        <div className="bar"><i style={{ width: Math.min(100, s.stats[k]) + "%" }} /></div>
                        <span><CountUp value={s.stats[k]} /></span>
                        <button className="btn ghost" disabled={s.statPoints <= 0 || (k === "CHA" && s.level < 10)} onClick={() => allocate(k)} aria-label={`Add one point to ${k}`}>+</button>
                      </div>
                    ))}
                  </div>
                </section>
                {/* ===== GOALS compartment ===== */}
                <section className="panel compartment" aria-label="Goals">
                  <div className="compartment-head">
                    <h2>🎯 GOALS</h2>
                    <span>{s.titles.map((t) => <span key={t} className="badge purple">{t}</span>)}</span>
                  </div>
                  <div className="goals-grid">
                    {s.goals.map((ggoal) => {
                      const pct = goalProgress(ggoal, s);
                      return (
                        <div className="goal-row" key={ggoal}>
                          <span className="goal-name">{ggoal}</span>
                          <div className="goal-bar-wrap">
                            <div className="bar goal-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${ggoal} progress`}>
                              <i style={{ width: pct + "%" }} />
                            </div>
                            <span className="goal-pct">{pct}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
                {/* ===== SHADOW ARMY compartment ===== */}
                <section className="panel compartment" aria-label="Shadow Army">
                  <div className="compartment-head"><h2>🌑 SHADOW ARMY</h2></div>
                  {(() => {
                    const next = SHADOWS.find((sh) => sh.lvl < 999 && s.level < sh.lvl);
                    return next ? (
                      <div className="shadow-next">
                        <span className="shadow-next-icon" aria-hidden="true">{next.icon}</span>
                        <div>
                          <p className="sys">Next shadow to unlock</p>
                          <h3>{next.name} · Lv.{next.lvl}</h3>
                          <p className="small">⚡ Super power: <b>{next.bonus}</b> — {next.power}</p>
                          <div className="goal-bar-wrap">
                            <div className="bar goal-bar" role="progressbar" aria-valuenow={Math.min(100, Math.round((s.level / next.lvl) * 100))} aria-valuemin={0} aria-valuemax={100} aria-label={`Progress to ${next.name}`}>
                              <i style={{ width: Math.min(100, (s.level / next.lvl) * 100) + "%" }} />
                            </div>
                            <span className="goal-pct">Lv.{s.level}/{next.lvl}</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="shadow-next-all">👑 ALL SHADOWS UNLOCKED, MONARCH. The army is yours. ARISE.</p>
                    );
                  })()}
                  <div className="shadow-grid">
                    {SHADOWS.map((sh) => {
                      const unlocked = s.level >= sh.lvl;
                      const isNext = sh.lvl < 999 && !unlocked && SHADOWS.find((x) => x.lvl < 999 && s.level < x.lvl)?.name === sh.name;
                      return (
                        <div key={sh.name} className={"shadow-card" + (unlocked ? " unlocked" : " locked") + (isNext ? " next" : "")}>
                          <span className="shadow-icon" aria-hidden="true">{unlocked || isNext ? sh.icon : "🔒"}</span>
                          <b>{unlocked || isNext ? sh.name : "Locked"}</b>
                          <span className="small muted">Lv.{sh.lvl === 999 ? "?" : sh.lvl}</span>
                          <span className="small">{unlocked ? sh.bonus : isNext ? "NEXT · " + sh.bonus : "🔒 " + sh.bonus}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
                <div className="panel">
                  <h2>PLAYER RECORD</h2>
                  {supabaseConfigured && !user && loginPanel}
                  {!supabaseConfigured && <p className="small muted">Simulation mode — add Supabase env vars in Vercel to enable cloud sync (see README).</p>}
                  <div className="avatarpick">{["⚔️", "🗡️", "👑", "🌑", "🐉", "🪈", "🔥", "💀"].map((a) => <button key={a} className={s.avatar === a && !s.avatarImage ? "on" : ""} onClick={() => persist({ ...s, avatar: a, avatarImage: "" })}>{a}</button>)}</div>
                  <div className="row">
                    <button className="btn ghost" onClick={() => persist({ ...s, awakened: false })}>Replay Awakening</button>
                    <button className="btn danger" onClick={() => { if (confirm("Reset ALL progress, Player? The System does not forgive twice.")) { forceUploadRef.current = true; persist({ ...fresh(), lastDate: today, weekKey: wk, monthKey: mk }); } }}>Reset</button>
                  </div>
                </div>
                {supabaseConfigured && user && (
                  <button className="btn signout-btn" onClick={signOut}>⏻ SIGN OUT</button>
                )}
              </>
            )}
            {tab === "quests" && (
              <>
                <h1>QUESTS</h1>
                <p className="sys">Reset at midnight Asia/Kolkata · Partial credit: use HALF honestly</p>
                {s.penalty && (
                  <div className="panel" style={{ borderColor: "var(--danger)" }}>
                    <h2>⚠️ PENALTY QUEST</h2>
                    <p>100 squats, or phone locked 1 hour, or double tomorrow's grind. No other EXP until cleared.</p>
                    <button className="btn danger" onClick={clearPenalty}>Penalty Cleared</button>
                  </div>
                )}
                {emergencyActive && (
                  <div className="panel" style={{ borderColor: "var(--gold)" }}>
                    <p className="sys">🚨 Emergency Quest — before midnight IST</p>
                    <h2>{emergency.title}</h2><p>{emergency.desc} · +{emergency.exp} EXP · +{emergency.gold} gold</p>
                    <button className="btn gold" onClick={completeEmergency}>Complete Emergency Quest</button>
                  </div>
                )}
                {!emergencyActive && s.emergencyDone !== today && <p className="muted small">🚨 Emergency Quest incoming today around {emergencyHour}:00 IST. Stay ready.</p>}
                <div className="tabs">
                  {["daily", "weekly", "monthly", "flute"].map((t) => <button key={t} className={"tab" + (qtab === t ? " on" : "")} onClick={() => setQtab(t)}>{t === "flute" ? "🎵 Flute Side Quest" : t}</button>)}
                </div>
                <div key={qtab} className="page-enter">
                {qtab === "flute" ? (
                  <div className="grid stagger">
                    {FLUTE.map((f, i) => (
                      <div key={f.title} className={"panel" + (i < s.fluteStage ? " done" : "")}>
                        <p className="sys">Stage {i + 1} · +{f.exp} EXP + Box</p>
                        <h3>{i < s.fluteStage ? "✅" : i === s.fluteStage ? "🎵" : "🔒"} {f.title}</h3>
                        <p className="muted">{f.desc}</p>
                        {i === s.fluteStage && <button className="btn" onClick={completeFlute}>Stage Complete</button>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid stagger">
                    {(qtab === "daily" ? daily : qtab === "weekly" ? WEEKLY : MONTHLY).map((q) => {
                      const done = (qtab === "daily" ? s.doneDaily : qtab === "weekly" ? s.doneWeekly : s.doneMonthly).includes(q.id);
                      return (
                        <div key={q.id} className={"panel quest" + (done ? " done" : "")}>
                          <div>
                            <span className="badge">{q.stat}</span><span className="badge gold">+{q.exp} EXP</span><span className="badge">🪙 {q.gold}</span>
                            <h3>{done ? "✅ " : ""}{q.title}</h3><p className="muted">{q.desc}</p>
                          </div>
                          {!done && <div className="row">
                            <button className="btn" onClick={() => completeQuest(q, qtab)}>Done</button>
                            <button className="btn ghost" onClick={() => completeQuest(q, qtab, 0.5)}>Half</button>
                          </div>}
                        </div>
                      );
                    })}
                  </div>
                )}
                </div>
                {qtab === "daily" && <p className="muted small">All daily quests complete = +50 EXP / +50 gold bonus. Safety: partial credit always; stop if pain or dizziness.</p>}
              </>
            )}
            {tab === "inventory" && (
              <>
                <h1>INVENTORY</h1><p className="sys">🪙 {s.gold} GOLD · Tap to use / equip</p>
                {s.inventory.length === 0 && <div className="panel"><p>Empty. Complete quests, level up and defeat monsters to earn drops, Player.</p></div>}
                <div className="grid stagger">
                  {s.inventory.map((i) => (
                    <div key={i.id} className={`panel rarity-${i.rarity}`}>
                      <h3>{i.icon} {i.name} ×{i.qty} {i.equipped && <span className="badge gold">EQUIPPED</span>}</h3>
                      <p className="sys">{i.rarity} · {i.kind}</p><p className="muted">{i.desc}</p>
                      <button className="btn" onClick={() => useItem(i)}>{i.kind === "equipment" ? (i.equipped ? "Unequip" : "Equip") : i.id === "box" ? "Open Box" : "Use"}</button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {tab === "shop" && (
              <>
                <div className="shop-head">
                  <h1>SHOP</h1>
                  <div className="gold-box" role="status" aria-label={`Player gold: ${s.gold}`}>
                    <span className="gold-box-coin" aria-hidden="true">🪙</span>
                    <span className="gold-box-text">
                      <span className="gold-box-label">PLAYER GOLD</span>
                      <span className="gold-box-amount"><CountUp value={s.gold} /></span>
                    </span>
                  </div>
                </div>
                <p className="sys">Daily deals rotate by date · No buy-back. The System is ruthless.</p>
                <h2>ITEMS</h2>
                <div className="grid stagger">
                  {SHOP.map((i) => {
                    const deal = pick(SHOP, today + "deal").id === i.id;
                    const price = Math.round((PRICES[i.id] || 100) * (deal ? 0.7 : 1));
                    return (
                      <div key={i.id} className={`panel rarity-${i.rarity}`}>
                        <h3>{i.icon} {i.name} {deal && <span className="badge gold">-30% TODAY</span>}</h3>
                        <p className="muted">{i.desc}</p>
                        <button className="btn" disabled={s.gold < price} onClick={() => buy(i)}>Buy · 🪙 {price}</button>
                      </div>
                    );
                  })}
                </div>
                <h2>SELL DROPS</h2>
                {s.inventory.filter((i) => i.kind === "material").length === 0 && <p className="muted">No monster drops to sell. Hunt first, Player.</p>}
                <div className="grid">
                  {s.inventory.filter((i) => i.kind === "material").map((i) => (
                    <div key={i.id} className="panel"><h3>{i.icon} {i.name} ×{i.qty}</h3>
                      <button className="btn ghost" onClick={() => sell(i)}>Sell 1 · 🪙 {i.sell}</button></div>
                  ))}
                </div>
                <h2>REAL-LIFE REWARD SHELF</h2>
                <div className="grid">
                  {REAL_LIFE.map((r) => (
                    <div key={r.id} className="panel"><h3>{r.icon} {r.name}</h3>
                      <button className="btn gold" disabled={s.gold < r.price} onClick={() => redeem(r)}>Redeem · 🪙 {r.price}</button></div>
                  ))}
                </div>
                {s.redeemed.length > 0 && <p className="muted small">Redeemed: {s.redeemed.join(" · ")}</p>}
              </>
            )}
            {tab === "monsters" && (
              <>
                <h1>MONSTERS & BOSSES</h1>
                <p className="sys">Fights cost 20 MP · {s.fightsToday}/5 daily fights · Wins {s.wins} · Losses {s.losses} · Losing costs fatigue, never EXP</p>
                {battle && (
                  <div className="panel battle-panel" key={battle.log.length}>
                    <h2>{battle.m.icon} {battle.m.name}</h2>
                    {battle.log.length > 1 && (() => { const last = battle.log[battle.log.length - 1]; const dmg = last.match(/(\d+)( CRITICAL)?/); return dmg ? <span className={"dmg-float" + (last.includes("CRITICAL") ? " crit" : "")} key={battle.log.length}>-{dmg[1]}{last.includes("CRITICAL") ? " CRIT!" : ""}</span> : null; })()}
                    {battle.log.map((l, i) => <p key={i} className={"small battle-line" + (l.includes("CRITICAL") ? " crit-line" : "")}>{l}</p>)}
                    {battle.over && <button className="btn" onClick={() => setBattle(null)}>Close</button>}
                  </div>
                )}
                <div className="grid stagger">
                  {MONSTERS.map((m) => (
                    <div key={m.id} className={"panel" + (s.level < m.minLvl ? " done" : "")}>
                      <span className={"badge " + (m.boss ? "danger" : "")}>{m.rank}-RANK{m.boss ? " BOSS" : ""}</span>
                      <h3 style={{ fontSize: 22 }}>{m.icon} {m.name}</h3>
                      <p className="muted">HP {m.hp} · ATK {m.atk} · DEF {m.def}<br />Reward: +{m.exp} EXP · 🪙 {m.gold} · Drop: {m.drop}</p>
                      <button className="btn" disabled={s.level < m.minLvl} onClick={() => fight(m)}>
                        {s.level < m.minLvl ? `🔒 LV.${m.minLvl}` : s.level >= 50 ? "ARISE — FIGHT" : "FIGHT"}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {tab === "progress" && <Progress s={s} />}
          </div>
        )}
      </main>
      {s.awakened && (
        <nav className="bottom">
          {[["home", "🏠 Home"], ["quests", "⚔️ Quests"], ["inventory", "🎒 Items"], ["shop", "🛒 Shop"], ["monsters", "👹 Fight"], ["progress", "📈 Growth"]].map(([k, label]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => { setTab(k); sfx("click"); }}>{label}</button>
          ))}
        </nav>
      )}
    </div>
  );
}

/* ============================== Profile picture ============================== */
async function processPfpFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("That file is not an image, Player.");
  if (file.size > 15 * 1024 * 1024) throw new Error("Image too large (max 15 MB). Choose a smaller photo.");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Could not read that image.")); i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2, sy = (img.naturalHeight - side) / 2;
    const out = Math.min(256, side);
    const canvas = document.createElement("canvas"); canvas.width = out; canvas.height = out;
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally { URL.revokeObjectURL(url); }
}
function AvatarView({ image, emoji, size = 72 }: { image?: string; emoji: string; size?: number }) {
  return image
    ? <span className="pfp-frame" style={{ width: size, height: size }}><img src={image} alt="Player profile" /></span>
    : <span className="pfp-frame pfp-emoji" style={{ width: size, height: size, fontSize: size * 0.5 }}>{emoji}</span>;
}
function PfpUpload({ image, emoji, onChange, onError }: { image?: string; emoji: string; onChange: (img: string) => void; onError: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  async function handle(file?: File | null) {
    if (!file) return;
    setBusy(true);
    try { const data = await processPfpFile(file); setPreview(data); }
    catch (e: any) { onError("⚠️ " + (e?.message || "Invalid image.")); }
    finally { setBusy(false); if (inputRef.current) inputRef.current.value = ""; }
  }
  return (
    <div className="pfp-upload">
      <AvatarView image={preview || image} emoji={emoji} size={88} />
      <div className="pfp-actions">
        <input ref={inputRef} type="file" accept="image/*" className="pfp-input" aria-label="Upload profile picture"
          onChange={(e) => handle(e.target.files?.[0])} />
        <button type="button" className="btn ghost" disabled={busy} onClick={() => inputRef.current?.click()}>
          {busy ? "⏳ Processing…" : image || preview ? "📸 Change Photo" : "📸 Upload Photo"}
        </button>
        {preview && <div className="row">
          <button type="button" className="btn gold" onClick={() => { onChange(preview); setPreview(""); }}>✓ Use This Photo</button>
          <button type="button" className="btn ghost" onClick={() => setPreview("")}>Cancel</button>
        </div>}
        {!preview && image && <button type="button" className="btn ghost" onClick={() => onChange("")}>🗑 Remove Photo</button>}
        <p className="muted small">From your photo library or camera. Centre-cropped square, compressed — syncs to all devices.</p>
      </div>
    </div>
  );
}
/* ============================== Onboarding ============================== */
function Onboarding({ s, onDone, onError }: { s: State; onDone: (s: State) => void; onError: (m: string) => void }) {
  const [stage, setStage] = useState(0);
  const [name, setName] = useState(s.name); const [avatar, setAvatar] = useState(s.avatar); const [avatarImage, setAvatarImage] = useState(s.avatarImage || "");
  const [tz, setTz] = useState(s.timezone); const [goals, setGoals] = useState<string[]>(s.goals);
  const [fitness, setFitness] = useState("HARDCORE"); const [study, setStudy] = useState("2 hours");
  const stages = ["IDENTITY", "ASSESSMENT", "GOALS", "CONFIRM"];
  return (
    <>
      <p className="sys">SYSTEM INITIALIZATION · IDENTITY VERIFICATION REQUIRED</p>
      <h1>A NEW PLAYER HAS BEEN DETECTED</h1>
      <p className="muted">Complete your registration to begin the awakening process.</p>
      <div className="tabs">{stages.map((st, i) => <span key={st} className={"tab" + (stage === i ? " on" : "")}>{i + 1}. {st}</span>)}</div>
      <p className="sys">AWAKENING PROGRESS {stage + 1} / 4</p>
      <div className="bar"><i style={{ width: `${((stage + 1) / 4) * 100}%` }} /></div>
      <div className="grid" style={{ marginTop: 16 }}>
        <div className="panel">
          {stage === 0 && <>
            <h2>IDENTITY REGISTRATION</h2><p className="muted small">Stored in your private player record.</p>
            <label>Player Name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sung Jin-Woo" />
            <label>Timezone</label>
            <select value={tz} onChange={(e) => setTz(e.target.value)}>
              {["Asia/Kolkata", "Asia/Tokyo", "Asia/Singapore", "Asia/Dubai", "UTC", "Europe/London", "America/New_York"].map((z) => <option key={z}>{z}</option>)}
            </select>
            <label>Profile Picture</label>
            <PfpUpload image={avatarImage} emoji={avatar} onChange={setAvatarImage} onError={onError} />
            <label>Or choose an emblem avatar</label>
            <div className="avatarpick">{["⚔️", "🗡️", "👑", "🌑", "🐉", "🪈", "🔥", "💀"].map((a) => <button key={a} className={avatar === a && !avatarImage ? "on" : ""} onClick={() => { setAvatar(a); setAvatarImage(""); }}>{a}</button>)}</div>
          </>}
          {stage === 1 && <>
            <h2>ASSESSMENT</h2><p className="muted small">The System calibrates your grind. Honesty required.</p>
            <label>Training intensity</label>
            <select value={fitness} onChange={(e) => setFitness(e.target.value)}>
              <option value="NORMAL">NORMAL — building up</option>
              <option value="HARDCORE">HARDCORE — Jinwoo grind</option>
              <option value="HARDCORE+">HARDCORE+ — no mercy</option>
            </select>
            <label>Daily study capacity</label>
            <select value={study} onChange={(e) => setStudy(e.target.value)}>
              <option>1 hour</option><option>2 hours</option><option>3 hours</option><option>4+ hours</option>
            </select>
            <p className="muted small">Calibration: {fitness} · Study {study} · Flute 20 min/day. Quests scale safely by level; partial credit always.</p>
          </>}
          {stage === 2 && <>
            <h2>GOALS</h2><p className="muted small">Your quests are randomised from these goals.</p>
            {GOALS.map((ggoal) => (
              <p key={ggoal}><button className={"tab" + (goals.includes(ggoal) ? " on" : "")} onClick={() => setGoals(goals.includes(ggoal) ? goals.filter((x) => x !== ggoal) : [...goals, ggoal])}>
                {goals.includes(ggoal) ? "✓ " : ""}{ggoal}</button></p>
            ))}
          </>}
          {stage === 3 && <>
            <h2>CONFIRM AWAKENING</h2>
            <div className="row" style={{ alignItems: "center" }}><AvatarView image={avatarImage} emoji={avatar} size={56} /><p><b>{name}</b> · {tz}</p></div>
            <p>Calibration: {fitness} · Study {study}</p>
            <p>Start: LV.1 · E-RANK · Weakest Hunter · STR/AGI/INT/VIT 10</p>
            <ul>{goals.map((ggoal) => <li key={ggoal}>{ggoal}</li>)}</ul>
          </>}
          <div className="row">
            {stage > 0 && <button className="btn ghost" onClick={() => setStage(stage - 1)}>← Back</button>}
            {stage < 3
              ? <button className="btn" disabled={stage === 0 && !name.trim()} onClick={() => setStage(stage + 1)}>Continue →</button>
              : <button className="btn gold" onClick={() => onDone({ ...s, name: name.trim() || s.name, avatar, avatarImage, timezone: tz, goals, calibration: fitness })}>⚔️ AWAKEN</button>}
          </div>
        </div>
        <div className="panel">
          <p className="sys">&gt;_ HUD PREVIEW</p><div style={{ textAlign: "center" }}><AvatarView image={avatarImage} emoji={avatar} size={72} /><p className="sys">{name || "Player"}</p></div>
          <div className="diamond"><div><span className="sys">LEVEL</span><b>1</b></div></div>
          <p style={{ textAlign: "center" }}>E-RANK · Weakest Hunter<br />EXP 0 / 100 · 🔥 0 day streak</p>
          <p className="small">⚔️ Daily quests: Jinwoo grind, study, flute, diet, partner, secret quest<br />
            🚨 Emergency quest at a random hour, deadline midnight<br />
            👹 Fight Junk Food Slime, Distraction Imp, Exam Anxiety Dragon<br />
            🎁 Level up: +3 stat points, Random Box, shadow army unlocks<br />
            👑 Lv.10 Player → Lv.25 Necromancer → Lv.50 Shadow Lord → Lv.100 Shadow Monarch</p>
          <p className="muted small">{supabaseConfigured ? "Cloud record available — sign in on Home to sync devices." : "SIMULATION MODE — DATA STAYS IN THIS BROWSER until Supabase is configured."}</p>
        </div>
      </div>
    </>
  );
}
/* ============================== Progress ============================== */
function Progress({ s }: { s: State }) {
  const hist = s.history.slice(-14);
  const maxExp = Math.max(100, ...hist.map((h) => h.exp));
  const stats = (Object.keys(s.stats) as Stat[]).filter((k) => k !== "CHA" || s.level >= 10);
  const cx = 110, cy = 110, R = 82;
  const pts = stats.map((k, i) => {
    const a = (i / stats.length) * Math.PI * 2 - Math.PI / 2;
    const r = Math.min(1, s.stats[k] / 60) * R;
    return `${cx + Math.cos(a) * r},${cy + Math.sin(a) * r}`;
  }).join(" ");
  let cum = 0; const cumPts = s.history.map((h, i) => { cum += h.exp; return `${(i / Math.max(1, s.history.length - 1)) * 300},${110 - Math.min(100, cum / 40)}`; }).join(" ");
  return (
    <>
      <h1>GROWTH</h1>
      <p className="sys">LV.{s.level} · 🔥 {s.streak} day streak · Wins {s.wins} · Losses {s.losses} · 🪙 {s.gold}</p>
      <div className="grid">
        <div className="panel"><h2>EXP / DAY</h2>
          {hist.length === 0 && <p className="muted">Complete quests to draw your first graph, Player.</p>}
          <svg viewBox="0 0 320 140" width="100%">
            {hist.map((h, i) => <rect key={h.date} x={8 + i * 22} y={130 - (h.exp / maxExp) * 115} width="15" height={(h.exp / maxExp) * 115} fill="#35d6ff" />)}
          </svg>
          <p className="muted small">{hist.map((h) => `${h.date.slice(5)}: ${h.exp}`).join(" · ")}</p>
        </div>
        <div className="panel"><h2>STAT RADAR</h2>
          <svg viewBox="0 0 220 220" width="100%" style={{ maxWidth: 280 }}>
            <polygon points={stats.map((_, i) => { const a = (i / stats.length) * Math.PI * 2 - Math.PI / 2; return `${cx + Math.cos(a) * R},${cy + Math.sin(a) * R}`; }).join(" ")} fill="none" stroke="rgba(53,214,255,.35)" />
            <polygon points={pts} fill="rgba(53,214,255,.28)" stroke="#35d6ff" strokeWidth="2" />
            {stats.map((k, i) => { const a = (i / stats.length) * Math.PI * 2 - Math.PI / 2; return <text key={k} x={cx + Math.cos(a) * (R + 16)} y={cy + Math.sin(a) * (R + 16)} fill="#e8f6ff" fontSize="11" textAnchor="middle">{k} {s.stats[k]}</text>; })}
          </svg>
        </div>
        <div className="panel"><h2>CUMULATIVE EXP</h2>
          <svg viewBox="0 0 320 130" width="100%"><polyline points={cumPts} fill="none" stroke="#ffd34d" strokeWidth="2.5" /></svg>
          <p className="muted small">Level curve: {expNeed(s.level)} EXP to Lv.{s.level + 1}. Early levels ~100 EXP, rising with level.</p>
        </div>
        <div className="panel"><h2>COMPLETION HEATMAP</h2>
          <div className="heat">{Array.from({ length: 56 }).map((_, i) => {
            const h = s.history[s.history.length - 56 + i];
            return <i key={i} className={h && h.done >= 4 ? "on" : ""} title={h ? `${h.date}: ${h.done}/${h.total}` : ""} />;
          })}</div>
          <p className="muted small">Lit cells = 4+ daily quests cleared. Gold earned/spent and streak history live in your player record.</p>
        </div>
      </div>
    </>
  );
}
