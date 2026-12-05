// 🎤 讀音挑戰 — Pronunciation: see the word, say it, and the phone's speech recognition checks it.
// Uses the browser's built-in SpeechRecognition (Siri dictation on iPhone, Google voice typing on Android).
// Two tries per word; a match earns a star. Misses never cost stars (recognition can mishear children).
import { h, pic, hanzi, wait } from '../ui.js';

const getSR = () => window.SpeechRecognition || window.webkitSpeechRecognition;
export const recognitionSupported = () => !!getSR();

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const recogLang = lang => (lang === 'en' ? 'en-GB' : isIOS() ? 'zh-HK' : 'yue-Hant-HK');

// Listen once. Resolves with { alts: [...transcripts], error }.
export function listen(lang, maxMs = 7000) {
  return new Promise(resolve => {
    const SR = getSR();
    if (!SR) { resolve({ alts: [], error: 'unsupported' }); return; }
    const rec = new SR();
    rec.lang = recogLang(lang);
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 5;
    const alts = [];
    let error = '';
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); resolve({ alts, error }); };
    rec.onresult = e => {
      for (const result of e.results) for (const alt of result) if (alt.transcript) alts.push(alt.transcript);
    };
    rec.onerror = e => { error = e.error || 'error'; };
    rec.onend = finish;
    const timer = setTimeout(() => { try { rec.stop(); } catch (e) { /* ignore */ } setTimeout(finish, 800); }, maxMs);
    try { rec.start(); } catch (e) { error = e.message; finish(); }
  });
}

// ---------- Matching ----------
const ZH_DIGITS = { 0: '零', 1: '一', 2: '二', 3: '三', 4: '四', 5: '五', 6: '六', 7: '七', 8: '八', 9: '九', 10: '十' };
const EN_NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

const zhClean = s => s.replace(/\d+/g, d => ZH_DIGITS[d] || d).replace(/[\s\p{P}]/gu, '');
const enClean = s => s.toLowerCase().replace(/\b\d+\b/g, d => EN_NUMBERS[d] || d).replace(/[^a-z]/g, '');

function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// Did any of the heard alternatives say the word?
export function matches(w, alts, lang) {
  if (lang === 'en') {
    const target = enClean(w.char);
    return alts.some(a => {
      const heard = enClean(a);
      if (heard.includes(target)) return true;
      // a small slip on a longer word ("shoe" for "shoes", "giraf" for "giraffe") still counts;
      // short words (cat, dog) must match exactly
      if (target.length >= 4 && editDistance(heard, target) <= 1) return true;
      // a long word with its ending clipped ("giraf") is fine; a different word ("elegant") is not
      return target.length >= 7 && heard.length >= target.length - 2 && target.startsWith(heard);
    });
  }
  const targets = [w.char, w.say].filter(Boolean).map(zhClean);
  return alts.some(a => targets.some(t => zhClean(a).includes(t)));
}

// ---------- Game ----------
export function start(ctx) {
  const en = ctx.lang === 'en';
  const T = en
    ? { tap: 'Tap the microphone and say the word.', listening: 'Listening…', heard: 'I heard', nothing: "I didn't hear anything. Try again!", tryAgain: 'Not quite. Listen and try again.', next: "Let's try the next one.", error: 'The microphone is not working. Ask a grown-up to check.' }
    : { tap: '撳個咪，讀出呢個字。', listening: '我聽緊…', heard: '聽到', nothing: '聽唔到你把聲，再講一次！', tryAgain: '差少少，聽吓再讀一次。', next: '我哋試下一個。', error: '個咪用唔到，請爸爸媽媽幫手睇吓。' };
  let i = 0;

  async function round() {
    if (!ctx.alive()) return;
    const w = ctx.words[i];
    ctx.progress(i, ctx.words.length);
    let tries = 0;
    let busy = false;

    const heardLine = h('div', { class: 'say-heard' }, T.tap);
    const mic = h('button', { class: 'say-mic', 'aria-label': 'Microphone' }, '🎤');
    const listenBtn = h('button', { class: 'big-btn', 'aria-label': 'Listen', onclick: () => { if (!busy) { ctx.sfx.tap(); ctx.say(w); } } }, '🔊');
    const card = h('div', { class: 'say-card' }, pic(w, 'small'), hanzi(w, false));

    const nextWord = async () => {
      await wait(500);
      if (!ctx.alive()) return;
      i++;
      if (i >= ctx.words.length) ctx.done(); else round();
    };

    mic.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      ctx.stopSpeech();
      ctx.sfx.tap();
      mic.classList.add('listening');
      heardLine.textContent = T.listening;
      heardLine.className = 'say-heard';
      const { alts, error } = await listen(ctx.lang);
      mic.classList.remove('listening');
      if (!ctx.alive()) return;

      if (error && error !== 'no-speech' && error !== 'aborted' && !alts.length) {
        heardLine.textContent = T.error;
        heardLine.classList.add('bad');
        ctx.reportMicError(error);
        busy = false;
        return;
      }
      if (!alts.length) {
        heardLine.textContent = T.nothing;
        await ctx.speak(T.nothing);
        busy = false;
        return;
      }

      tries++;
      const ok = matches(w, alts, ctx.lang);
      heardLine.replaceChildren(`${T.heard}：「${alts[0]}」 `, h('b', {}, ok ? '✔' : '✘'));
      heardLine.classList.add(ok ? 'good' : 'bad');
      if (ok) {
        card.classList.add('correct');
        ctx.sfx.chime();
        ctx.confetti();
        ctx.record({ id: `say-${w.id}` }, tries === 1);
        ctx.star();
        await ctx.speak(`${ctx.praise()}${en ? ' ' : ''}${w.say || w.char}`);
        await nextWord();
        return;
      }
      ctx.sfx.boop();
      ctx.wiggle(card);
      if (tries < 2) {
        await ctx.speak(T.tryAgain);
        await ctx.say(w);
        busy = false;
        return;
      }
      // Second miss: hear it once more and move on (no star lost).
      ctx.record({ id: `say-${w.id}` }, false);
      await ctx.say(w);
      await ctx.speak(T.next);
      await nextWord();
    });

    ctx.body.replaceChildren(h('div', { class: 'say-stage' },
      card,
      h('div', { class: 'say-controls' }, listenBtn, mic),
      heardLine));

    await wait(250);
    await ctx.say(w);
  }

  round();
}
