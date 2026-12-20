import { useSyncExternalStore } from 'react';
import am from './am.json';

// App language. English is the source; Amharic comes from am.json (exact phrases) and the patterns below
// (phrases with numbers or names in them). Anything not found stays in English, so nothing ever breaks.
// The UI kit (Txt, Button, Field, Row, Section…) translates its own text, so screens just write English.

export type Lang = 'en' | 'am';
export type CalendarKind = 'gregorian' | 'ethiopian' | 'both';
let lang: Lang = 'en';
let calendar: CalendarKind = 'gregorian';
let version = 0; // changes with language or calendar, so screens re-render
const listeners = new Set<() => void>();
const cache = new Map<string, string>();

/**
 * The organisation's own words, used in every sentence: "Ask your Bank Admin" becomes "Ask your System Admin",
 * "your bank" becomes "your office" for a government office. Banks with the standard names see no change.
 */
type Vocabulary = { admin: string; org: string; orgType: string };
let vocab: Vocabulary | null = null;
export function setVocabulary(next: Vocabulary | null) {
  const same = JSON.stringify(next) === JSON.stringify(vocab);
  if (same) return;
  vocab = next && (next.orgType !== 'bank' || next.admin !== 'Bank Admin') ? next : null;
  cache.clear();
  version++;
  listeners.forEach((l) => l());
}
const AM_ORG: Record<string, { your: string; the: string }> = {
  government: { your: 'መሥሪያ ቤትዎ', the: 'የመሥሪያ ቤቱ' },
  company: { your: 'ድርጅትዎ', the: 'የድርጅቱ' },
  other: { your: 'ድርጅትዎ', the: 'የድርጅቱ' },
};
function withVocabulary(s: string): string {
  if (!vocab) return s;
  const { admin, org, orgType } = vocab;
  const Org = org.charAt(0).toUpperCase() + org.slice(1);
  let out = s.replace(/\bBank Admins\b/g, `${admin}s`).replace(/\bBank Admin\b/g, admin);
  if (orgType !== 'bank') {
    out = out
      .replace(/\byour bank\b/g, `your ${org}`)
      .replace(/\bYour bank\b/g, `Your ${org}`)
      .replace(/\bthe bank\b/g, `the ${org}`)
      .replace(/\bThe bank\b/g, `The ${org}`)
      .replace(/\bthis bank\b/g, `this ${org}`)
      .replace(/\beach bank\b/g, `each ${org}`)
      .replace(/\bBank\b(?= (name|is active))/g, Org);
    const am = AM_ORG[orgType];
    if (am) out = out.replace(/ባንክዎ/g, am.your).replace(/የባንኩ/g, am.the);
  }
  const amAdmin = dict[admin] ?? admin;
  out = out
    .replace(/የባንክ አስተዳዳሪዎ/g, `${amAdmin}ዎ`)
    .replace(/የባንክ አስተዳዳሪው/g, amAdmin)
    .replace(/የባንክ አስተዳዳሪ/g, amAdmin);
  return out;
}

const LANG_ISO: Record<Lang, string> = { en: 'en', am: 'am' };

export function setLang(next: Lang) {
  if (next === lang) return;
  lang = next;
  cache.clear();
  version++;
  listeners.forEach((l) => l());
  if (typeof document !== 'undefined') document.documentElement.lang = LANG_ISO[next];
}
export const getLang = () => lang;
/** Gregorian, Ethiopian (ዓ.ም) or both: how this person reads dates. */
export function setCalendar(next: CalendarKind) {
  if (next === calendar) return;
  calendar = next;
  version++;
  listeners.forEach((l) => l());
}
export const getCalendar = () => calendar;
/** Re-render when the language or the calendar changes. Returns the language. */
export function useLang(): Lang {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => version,
  );
  return lang;
}

const dict = am as Record<string, string>;
const word = (s: string) => dict[s] ?? dict[s.charAt(0).toUpperCase() + s.slice(1)];
type Rule = [RegExp, (...m: string[]) => string];

const rules: Rule[] = [
  [/^(\d+) new$/, (n) => `${n} አዲስ`],
  [/^(\d+) already there$/, (n) => `${n} ቀድሞ ያሉ`],
  [/^(\d+) with errors \(skipped\)$/, (n) => `${n} ስህተት ያለባቸው (ታልፈዋል)`],
  [/^(\d+) with errors$/, (n) => `${n} ስህተት ያለባቸው`],
  [/^(\d+) ready$/, (n) => `${n} ዝግጁ`],
  [/^(\d+) key customers$/, (n) => `${n} ቁልፍ ደንበኞች`],
  [/^(\d+) open findings$/, (n) => `${n} ክፍት ግኝቶች`],
  [/^(\d+) overdue loans$/, (n) => `${n} ጊዜያቸው ያለፈ ብድሮች`],
  [/^(\d+) below (\d+)%$/, (n, p) => `${n} ከ${p}% በታች`],
  [/^(\d+) days?$/, (n) => `${n} ቀናት`],
  [/^(\d+) units$/, (n) => `${n} ክፍሎች`],
  [/^(\d+) rows$/, (n) => `${n} ረድፎች`],
  [/^(\d+) units, (\d+) people$/, (u, p) => `${u} ክፍሎች፣ ${p} ሰዎች`],
  [/^(\d+) warnings? given$/, (n) => `${n} ማስጠንቀቂያ ተሰጥቷል`],
  [/^(\d+) min$/, (n) => `${n} ደቂቃ`],
  [/^(\d+) hours?$/, (n) => `${n} ሰዓት`],
  [/^(\d+)% of plan$/, (n) => `የዕቅዱ ${n}%`],
  [/^worst (\d+)% of plan$/, (n) => `ደካማው የዕቅዱ ${n}%`],
  [/^Day (\d+)$/, (n) => `ቀን ${n}`],
  [/^Level (\d+)$/, (n) => `ደረጃ ${n}`],
  [/^Row (\d+)$/, (n) => `ረድፍ ${n}`],
  [/^Issues \((\d+)\)$/, (n) => `ችግሮች (${n})`],
  [/^Tasks \((\d+)\/(\d+) done\)$/, (a, b) => `ተግባራት (${a}/${b} ተጠናቀዋል)`],
  [/^Finish visit \((\d+)\/(\d+)\)$/, (a, b) => `ጉብኝቱን ጨርስ (${a}/${b})`],
  [/^Opened (\d+) times?$/, (n) => `${n} ጊዜ ተከፍቷል`],
  [/^Import (\d+) units and (\d+) people$/, (u, p) => `${u} ክፍሎችንና ${p} ሰዎችን አስገባ`],
  [/^Import (\d+) correct rows?$/, (n) => `${n} ትክክለኛ ረድፎችን አስገባ`],
  [/^At least (\d+) characters, with letters and a number$/, (n) => `ቢያንስ ${n} ቁምፊዎች፣ ፊደላትና ቁጥርን ጨምሮ`],
  [/^VIP list \((\d+) with consent\)$/, (n) => `የVIP ዝርዝር (${n} የተስማሙ)`],
  [/^(\d+) waiting to send$/, (n) => `${n} ለመላክ በመጠባበቅ ላይ`],
  [/^(\d+) not sent: tap to see why$/, (n) => `${n} አልተላኩም፡ ምክንያቱን ለማየት ይንኩ`],
  [/^Sending (\d+)…$/, (n) => `${n} በመላክ ላይ…`],
  [/^Access like:? (.+)$/, (x) => `ፈቃዱ እንደ ${x}`],
  [/^(\d+) standard in use$/, (n) => `${n} መደበኛ በጥቅም ላይ`],
  [/^(\d+) own$/, (n) => `${n} የራሱ`],
  [/^(\d+) people$/, (n) => `${n} ሰዎች`],
  [/^(\d+) users?$/, (n) => `${n} ተጠቃሚዎች`],
  [/^(\d+) people$/, (n) => `${n} ሰዎች`],
  [/^Level (\d+)$/, (n) => `ደረጃ ${n}`],
  [/^In (\d+) min$/, (n) => `በ${n} ደቂቃ`],
];
const words: Record<string, string> = {
  'Due today': 'ዛሬ የሚደርስ',
  'not imported': 'አልገባም',
  'welcome list kept': 'የእንኳን ደህና መጡ ዝርዝሩ ተቀምጧል',
  'Not sent': 'አልተላከም',
  'no recipient yet': 'እስካሁን ተቀባይ የለም',
  'in progress': 'በሂደት ላይ',
  private: 'ሚስጥራዊ',
};

/** English text → the person's language. Safe on any string: unknown text comes back unchanged. */
export function translate(s: string): string {
  if (!s) return s;
  if (lang === 'en') return vocab ? withVocabulary(s) : s;
  const hit = cache.get(s);
  if (hit !== undefined) return hit;
  let out = word(s) ?? words[s];
  if (out === undefined) {
    for (const [re, fn] of rules) {
      const m = s.match(re);
      if (m) {
        out = fn(...m.slice(1));
        break;
      }
    }
  }
  if (out === undefined && s.includes(' · ')) out = s.split(' · ').map(translate).join(' · ');
  if (out === undefined) out = s;
  out = withVocabulary(out);
  if (cache.size > 5000) cache.clear();
  cache.set(s, out);
  return out;
}
export const t = translate;

/** Translate the string parts of React children (other parts are left alone). */
export function tChildren<C>(children: C): C {
  if (lang === 'en' && !vocab) return children;
  if (typeof children === 'string') return translate(children) as any;
  if (Array.isArray(children) && children.every((c) => typeof c === 'string' || typeof c === 'number')) {
    const joined = children.join('');
    const whole = translate(joined);
    if (whole !== joined) return whole as any;
    return children.map((c) => (typeof c === 'string' ? translate(c) : c)) as any;
  }
  if (Array.isArray(children)) return children.map((c) => (typeof c === 'string' ? translate(c) : c)) as any;
  return children;
}

/** Locale for dates and numbers. */
export const dateLocale = () => (lang === 'am' ? 'am-ET' : undefined);

// Sentences with a name or free text in them. The app says which sentence it means, so people's own words
// (a task called "Call the CEO office") are never mistaken for an app phrase.
const templates: Record<string, string> = {
  '{0} · page {1} of {2}': '{0} · ገጽ {1} ከ{2}',
  'Pages ({0})': 'ገጾች ({0})',
  '{0} positions': '{0} የሥራ መደቦች',
  'The standard guide has {0} pages': 'መደበኛው መመሪያ {0} ገጾች አሉት',
  'checked by {0}': 'በ{0} ተመርምሯል',
  '{0} readers': '{0} አንባቢዎች',
  'Sent back: {0}': 'ተመልሷል፦ {0}',
  'By {0}': 'በ{0}',
  '{0} articles': '{0} ጽሑፎች',
  'Yes ({0})': 'አዎ ({0})',
  'No ({0})': 'አይ ({0})',
  'Articles to review ({0})': 'የሚመረመሩ ጽሑፎች ({0})',
  'Topics ({0})': 'ርዕሶች ({0})',
  'Recorded as {0}': 'በ{0} ተመዝግቧል',
  'due {0}': 'እስከ {0}',
  '{0} overdue': '{0} ጊዜ ያለፈባቸው',
  '{0} in all': 'በጠቅላላ {0}',
  '{0} · due {1}': '{0} · እስከ {1}',
  'Cases to handle ({0})': 'የሚያዙ ጉዳዮች ({0})',
  'Cases to handle ({0}, {1} overdue)': 'የሚያዙ ጉዳዮች ({0}፣ {1} ጊዜ ያለፈባቸው)',
  '{0} open': '{0} ክፍት',
  '{0} · {1} to {2}': '{0} · ከ{1} እስከ {2}',
  'overdue since {0}': 'ከ{0} ጀምሮ ጊዜው አልፏል',
  '{0} of {1} confirmed': 'ከ{1} {0} አረጋግጠዋል',
  'version {0}': 'ቅጂ {0}',
  'To read and confirm ({0})': 'የሚነበቡና የሚረጋገጡ ({0})',
  'Version {0} · {1}': 'ቅጂ {0} · {1}',
  'confirmed {0}': '{0} አረጋግጧል',
  '{0} opened it': '{0} ከፍተውታል',
  'Kinds of document ({0})': 'የሰነድ ዓይነቶች ({0})',
  'Changes apply to {0} only. Leave a field empty to use the standard name.': 'ለውጦቹ ለ{0} ብቻ ይሠራሉ። መደበኛውን ስም ለመጠቀም መስኩን ባዶ ይተዉት።',
  'Not working ({0})': 'አይሠራም ({0})',
  'Moved from {0} to {1}': 'ከ{0} ወደ {1} ተዛውሯል',
  'service every {0} months': 'በየ{0} ወሩ ጥገና',
  'Returned by {0}': 'በ{0} ተመልሷል',
  'Status: {0}': 'ደረጃ፦ {0}',
  'Condition: {0}': 'ሁኔታ፦ {0}',
  '{0} · service {1}': '{0} · ጥገና {1}',
  'Service due ({0})': 'ጥገና የደረሰባቸው ({0})',
  'Service due {0}': 'ጥገና {0} ደርሷል',
  'Under repair ({0})': 'በጥገና ላይ ({0})',
  'All ({0})': 'ሁሉም ({0})',
  'Added as {0}': 'በ{0} ተመዝግቧል',
  '{0} not working': '{0} አይሠሩም',
  'Categories ({0})': 'ዘርፎች ({0})',
  'Left empty: {0} months after it was bought': 'ባዶ ከሆነ፦ ከተገዛ ከ{0} ወራት በኋላ',
  'Given to {0}': 'ለ{0} ተሰጥቷል',
  'service {0}': 'ጥገና {0}',
  'Set the budget of {0}': 'የ{0} በጀት አውጣ',
  'Its own budget: {0}': 'የራሱ በጀት፦ {0}',
  '{0} · {1}': '{0} · {1}',
  'spent {0}, no budget': 'ወጪ {0}፣ በጀት የለም',
  '{0} of {1}': '{0} ከ{1}',
  'Offices under {0}': 'ከ{0} ሥር ያሉ ጽሕፈት ቤቶች',
  '{0} over': '{0} በልጧል',
  '{0} approved': '{0} ጸድቋል',
  'Expense categories ({0})': 'የወጪ ዘርፎች ({0})',
  '{0}: {1} of {2} ETB': '{0}፦ {1} ከ{2} ብር',
  '{0} awaiting approval': '{0} ማጽደቅ በመጠበቅ ላይ',
  '{0} remaining': '{0} ቀሪ',
  'Step {0} of {1} · with {2}': 'ደረጃ {0} ከ{1} · {2} ዘንድ',
  'Step {0}': 'ደረጃ {0}',
  'To approve ({0})': 'የሚጸድቁ ({0})',
  'Goes to: {0}': 'የሚሄደው ወደ፦ {0}',
  'Request types ({0})': 'የጥያቄ ዓይነቶች ({0})',
  'Earlier round {0}': 'የቀድሞ ዙር {0}',
  'Approval steps ({0} of {1})': 'የማጽደቅ ደረጃዎች (ከ{1} {0})',
  'From {0} · {1}': 'ከ{0} · {1}',
  '{0} (from {1} ETB)': '{0} (ከ{1} ብር ጀምሮ)',
  '{0}% done': '{0}% ተጠናቋል',
  '{0} of {1} milestones': 'ከ{1} {0} ምዕራፎች',
  'Milestone {0}': 'ምዕራፍ {0}',
  'Owner: {0}': 'ባለቤት፦ {0}',
  'Budget {0} · spent {1} ({2}%)': 'በጀት {0} · ወጪ {1} ({2}%)',
  'Milestones ({0} of {1})': 'ምዕራፎች (ከ{1} {0})',
  'spent {0}': 'ወጪ {0}',
  'Team ({0})': 'ቡድን ({0})',
  'Team ranking · {0}': 'የቡድን ደረጃ · {0}',
  '{0} results to confirm': '{0} የሚረጋገጡ ውጤቶች',
  '{0} without target': '{0} ያለ ዒላማ',
  'KPI score so far ({0}% of the total; behaviour {1}%)': 'እስካሁን የKPI ውጤት (ከጠቅላላው {0}%፤ ባህሪ {1}%)',
  'weight {0}%': 'ክብደት {0}%',
  'actual {0}': 'ክንውን {0}',
  'target {0}': 'ዒላማ {0}',
  '{0}% achieved': '{0}% ተሳክቷል',
  '{0} waiting for confirmation': '{0} ማረጋገጫ በመጠባበቅ ላይ',
  'Confirm {0} results': '{0} ውጤቶችን አረጋግጥ',
  'KPIs {0}% · behaviour {1}': 'KPI {0}% · ባህሪ {1}',
  'Manager: {0}': 'ኃላፊ፦ {0}',
  'Self-review: {0}': 'የራስ ግምገማ፦ {0}',
  'Employee: {0}': 'ሠራተኛ፦ {0}',
  'Reviewer: {0}': 'ገምጋሚ፦ {0}',
  'Result ({0})': 'ውጤት ({0})',
  'Targets · {0}': 'ዒላማዎች · {0}',
  'Empty: the plan from the branch data ({0})': 'ባዶ፦ ከቅርንጫፍ መረጃ ዕቅድ ({0})',
  'Rate each behaviour from 1 (poor) to 5 (outstanding). Behaviour is {0}% of the total.': 'እያንዳንዱን ባህሪ ከ1 (ደካማ) እስከ 5 (እጅግ የላቀ) ይገምግሙ። ባህሪ ከጠቅላላው {0}% ነው።',
  'The rest ({0}%) is the behaviour rating. 100: KPIs only.': 'ቀሪው ({0}%) የባህሪ ግምገማ ነው። 100፦ KPI ብቻ።',
  'KPIs of this organisation ({0})': 'የዚህ ድርጅት KPIዎች ({0})',
  'Weights add up to {0}% (must be 100%)': 'ክብደቶች ድምር {0}% (100% መሆን አለበት)',
  '{0} days with no record': '{0} ቀናት ምንም አልተመዘገበም',
  'Starts {0}': 'በ{0} ይጀምራል',
  'In at {0}': 'በ{0} ገብተዋል',
  'out at {0}': 'በ{0} ወጥተዋል',
  'Leave to approve ({0})': 'የሚፈቀድ ፈቃድ ({0})',
  '{0} in': '{0} ገብተዋል',
  '{0} late': '{0} አርፍደዋል',
  '{0} on leave': '{0} በፈቃድ ላይ',
  '{0} absent': '{0} ቀርተዋል',
  '{0} not in yet': '{0} ገና አልገቡም',
  '{0} used · {1} waiting': '{0} ተወስዷል · {1} በመጠባበቅ ላይ',
  'Goes to {0}': 'ወደ {0} ይሄዳል',
  '{0} days': '{0} ቀናት',
  'Sent to {0} ({1} working days)': 'ወደ {0} ተልኳል ({1} የሥራ ቀናት)',
  'Sent ({0} working days)': 'ተልኳል ({0} የሥራ ቀናት)',
  '{0} days left': '{0} ቀናት ቀርተዋል',
  'Your manager {0} is told and decides.': 'ኃላፊዎ {0} ይነገራቸዋል፤ ይወስናሉ።',
  '{0} days left before this request': 'ከዚህ ጥያቄ በፊት {0} ቀናት ቀርተዋል',
  'in {0}': 'በ{0} ገቡ',
  'out {0}': 'በ{0} ወጡ',
  '{0} working days so far': 'እስካሁን {0} የሥራ ቀናት',
  '{0} present · {1} late · {2} on leave · {3} absent': '{0} ተገኝተዋል · {1} አርፍደዋል · {2} በፈቃድ · {3} ቀርተዋል',
  'Reports to {0}': 'ተጠሪነት ለ{0}',
  'Leave empty to use the head of the office: {0}': 'የቢሮውን ኃላፊ ለመጠቀም ባዶ ይተዉ፦ {0}',
  '{0}: off for the AI': '{0}፦ ለAI ዝግ ነው',
  'Answered by {0} on your own server': 'በራስዎ ሰርቨር ላይ ባለው {0} ተመልሷል',
  'Answered by {0}; names were hidden': 'በ{0} ተመልሷል፤ ስሞች ተደብቀዋል',
  '{0} AI requests left today': 'ዛሬ {0} የAI ጥያቄዎች ቀርተዋል',
  'Translated by {0} on your own server': 'በራስዎ ሰርቨር ላይ ባለው {0} ተተርጉሟል',
  'Translated by {0}; names were hidden': 'በ{0} ተተርጉሟል፤ ስሞች ተደብቀዋል',
  'Saved ({0}). Leave empty to keep it.': 'ተቀምጧል ({0})። ለማቆየት ባዶ ይተዉት።',
  'It works: {0}': 'ይሰራል፦ {0}',
  'Source: {0}': 'ምንጭ፦ {0}',
  'Shared with {0}': 'ለ{0} ሰዎች የተጋራ',
  'Present: {0}': 'የተገኙ፦ {0}',
  'Last changed by {0}': 'መጨረሻ ያስተካከለው፦ {0}',
  'Share with {0}': 'ለ{0} ሰዎች አጋራ',
  'Follow up by {0}': 'እስከ {0} ክትትል',
  'Send {0}': '{0}ን ላክ',
  'Follow up ({0})': 'ክትትል ({0})',
  '{0} other leaders had no visitors in this period.': 'ሌሎች {0} ኃላፊዎች በዚህ ጊዜ እንግዳ አልነበራቸውም።',
  'waiting {0} min': '{0} ደቂቃ እየጠበቁ',
  'Expected at {0}. Number {1} in the queue for {2}.': 'በ{0} ይጠበቃሉ። ለ{2} በወረፋ ቁጥር {1}።',
  'No appointment found. {0}’s office has been told; please ask the visitor to wait.': 'ቀጠሮ አልተገኘም። ለ{0} ቢሮ ተነግሯል፤ እንግዳው እንዲጠብቁ ይጠይቁ።',
  'To decide ({0})': 'ውሳኔ የሚጠብቁ ({0})',
  'Queue ({0})': 'ወረፋ ({0})',
  'Number {0}': 'ቁጥር {0}',
  '{0} people': '{0} ሰዎች',
  'Arrived {0}': '{0} ደረሱ',
  'by {0}': 'በ{0}',
  'Came before: {0}': 'ከዚህ በፊት የመጡበት፦ {0}',
  'Follow up: {0}': 'ክትትል፦ {0}',
  'Date, time, subject and office ({0})': 'ቀን፣ ሰዓት፣ ጉዳይና ቢሮ ({0})',
  '{0} served': '{0} ተስተናግደዋል',
  '{0} came': '{0} መጡ',
  '{0} with appointment': '{0} በቀጠሮ',
  'average wait {0} min': 'አማካይ ጥበቃ {0} ደቂቃ',
  '{0} left': '{0} ሄደዋል',
  '{0} sent on or given a date': '{0} ተመርተዋል ወይም ቀን ተሰጥቷቸዋል',
  '{0} waiting': '{0} እየጠበቁ',
  'Next: {0}': 'ቀጣይ፦ {0}',
  '{0} served of {1} today': 'ዛሬ ከ{1} {0} ተስተናግደዋል',
  '{0} SMS per visitor ({1})': 'ለእያንዳንዱ እንግዳ {0} ኤስኤምኤስ ({1})',
  'Case {0}': 'ጉዳይ {0}',
  'Code {0}': 'ኮድ {0}',
  'Default: {0}': 'መደበኛ፡ {0}',
  'Call {0}': 'ለ{0} ደውል',
  'Send to {0}': 'ወደ {0} ላክ',
  'Send to {0} for signature': 'ለፊርማ ወደ {0} ላክ',
  'Return to {0}': 'ወደ {0} መልስ',
  'Remove {0}': '{0}ን አስወግድ',
  'To {0}': 'ለ፡ {0}',
  'From {0}': 'ከ፡ {0}',
  'From {0}: please review': 'ከ{0}፡ እባክዎ ይገምግሙ',
  'Overdue since {0}': 'ከ{0} ጀምሮ ጊዜው ያለፈ',
  'Due {0}': 'የሚደርስበት፡ {0}',
  'Close by {0}': 'የሚዘጋበት፡ {0}',
  'Made {0}': 'የተሠራው፡ {0}',
  'ends {0}': 'ያበቃል፡ {0}',
  'no end date': 'ማብቂያ ቀን የለውም',
  '{0} wrote the draft': 'ረቂቁን የጻፈው፡ {0}',
  '{0} will be notified.': '{0} ይነገረዋል።',
  '{0} asked: {1}': '{0} የጠየቀው፡ {1}',
  'Withdrawn. The check page now shows it is no longer valid.': 'ተመልሷል። የማረጋገጫ ገጹ አሁን የማይሠራ መሆኑን ያሳያል።',
  'Withdrawn: {0}. The check page now shows it is no longer valid.': 'ተመልሷል፡ {0}። የማረጋገጫ ገጹ አሁን የማይሠራ መሆኑን ያሳያል።',
  'Drafted by {0}. Check it, change anything, then send.': 'በ{0} የተረቀቀ። ያረጋግጡ፣ ያስተካክሉ፣ ከዚያ ይላኩ።',
  'To sign · to {0}': 'የሚፈረም · ለ፡ {0}',
  '{0}, row {1}': '{0}፣ ረድፍ {1}',
};

/** Fill a sentence that holds names or free text: tx('Call {0}', name). Translates the sentence, not the name. */
export function tx(tpl: string, ...args: (string | number | null | undefined)[]): string {
  const out = lang === 'am' ? (templates[tpl] ?? tpl) : tpl;
  return out.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ''));
}
