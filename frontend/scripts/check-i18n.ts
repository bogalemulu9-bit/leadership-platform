import { setLang, translate, tx, tChildren } from '../src/i18n/index';
setLang('am');
const cases: [string, string][] = [
  ['Call the CEO office about the branch opening', 'Call the CEO office about the branch opening'],
  ['Send to HO the Q1 report', 'Send to HO the Q1 report'],
  ['Overdue · Yesterday', 'ጊዜው ያለፈ · ትናንት'],
  ['3 new', '3 አዲስ'],
  ['Import 4 units and 12 people', '4 ክፍሎችንና 12 ሰዎችን አስገባ'],
  ['Save', 'አስቀምጥ'],
  ['Prepare talking points', 'Prepare talking points'],
];
let bad = 0;
for (const [i, want] of cases) {
  const got = translate(i);
  if (got !== want) {
    bad++;
    console.log('FAIL', i, '→', got);
  }
}
if (tx('Call {0}', 'Abebe') !== 'ለAbebe ደውል') {
  bad++;
  console.log('FAIL tx');
}
if (JSON.stringify(tChildren(['Good morning', ', ', 'Demo'])) !== JSON.stringify(['እንደምን አደሩ', ', ', 'Demo'])) {
  bad++;
  console.log('FAIL children', tChildren(['Good morning', ', ', 'Demo']));
}
setLang('en');
if (translate('Save') !== 'Save' || tx('Call {0}', 'Abebe') !== 'Call Abebe') {
  bad++;
  console.log('FAIL en');
}
console.log(bad ? `${bad} failed` : 'all translator checks pass');

// Dates in each calendar (16 December 2026 = ታኅሣሥ 7, 2019 ዓ.ም)
import { setCalendar } from '../src/i18n/index';
import { dateText } from '../src/utils/dates';
const dateCases: [string, 'en' | 'am', 'gregorian' | 'ethiopian' | 'both', string][] = [
  ['2026-12-16', 'en', 'ethiopian', '7 Tahsas'],
  ['2026-12-16', 'am', 'ethiopian', 'ታኅሣሥ 7'],
  ['2027-09-11', 'am', 'ethiopian', 'ጳጉሜን 6'],
];
let dbad = 0;
for (const [iso, l, c, want] of dateCases) {
  setLang(l);
  setCalendar(c);
  const got = dateText(iso, { month: 'short' });
  if (!got.startsWith(want)) {
    dbad++;
    console.log('FAIL date', iso, l, c, '→', got);
  }
}
setLang('en');
setCalendar('both');
console.log('both:', dateText('2026-12-16', { weekday: 'short', month: 'short', year: true }));
setLang('am');
setCalendar('ethiopian');
console.log('am ethiopian:', dateText('2026-12-16', { weekday: 'long', month: 'long', year: true }));
console.log(dbad ? `${dbad} date checks failed` : 'all date checks pass');

// An organisation's own words: a government office with "System Admin"
import { setVocabulary, translate as tv } from '../src/i18n/index';
setLang('en');
setVocabulary({ admin: 'System Admin', org: 'office', orgType: 'government' });
const vocabCases: [string, string][] = [
  ['Forgot your password? Ask your Bank Admin to reset it.', 'Forgot your password? Ask your System Admin to reset it.'],
  ['Your bank has not switched on Tasks.', 'Your office has not switched on Tasks.'],
  ['Bank Admins', 'System Admins'],
];
let vbad = 0;
for (const [i, want] of vocabCases)
  if (tv(i) !== want) {
    vbad++;
    console.log('FAIL vocab', i, '→', tv(i));
  }
setLang('am');
if (!tv('Forgot your password? Ask your Bank Admin to reset it.').includes('የሲስተም አስተዳዳሪዎ')) {
  vbad++;
  console.log('FAIL vocab am', tv('Forgot your password? Ask your Bank Admin to reset it.'));
}
setVocabulary(null);
setLang('en');
if (tv('Ask your Bank Admin') !== 'Ask your Bank Admin') {
  vbad++;
  console.log('FAIL vocab reset');
}
console.log(vbad ? `${vbad} vocabulary checks failed` : 'all vocabulary checks pass');
