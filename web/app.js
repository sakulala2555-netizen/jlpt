/**
 * 日検練習 - 模組化前端核心
 * 資料源透過 DATA_BASE 動態載入 JSON，未來併入主教學網站只需覆寫 window.JLPT_DATA_BASE。
 */
const DATA_BASE = window.JLPT_DATA_BASE || '../data';

const state = {
  catalog: null,
  cache: new Map(), // key: `${level}/${cat}` -> array
  level: 'N3',
  cat: 'vocab',
  src: 'all',
  tag: 'ALL',
  mode: 'instant',
  count: 10,
  readSet: 'A',
  lastRunner: 'quiz',
};

let QS = [];
let qi = 0;
let correct = 0;
let userAnswers = [];
let wrongBank = loadJSON('jlpt_wrong_v2', []);
let histBank = loadJSON('jlpt_hist_v2', []);

function loadJSON(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) || fallback;
  } catch {
    return fallback;
  }
}

function saveStorage() {
  try {
    localStorage.setItem('jlpt_wrong_v2', JSON.stringify(wrongBank));
    localStorage.setItem('jlpt_hist_v2', JSON.stringify(histBank));
  } catch {}
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 每次出題動態洗牌選項，杜絕選項位置偏差 */
function prepareQuestion(q, catKey, extra = {}) {
  const indexed = (q.opts || []).map((text, idx) => ({ text, isAns: idx === q.ans }));
  const shuffled = shuffle(indexed);
  return {
    ...q,
    ...extra,
    catKey,
    opts: shuffled.map((x) => x.text),
    ans: shuffled.findIndex((x) => x.isAns),
  };
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function loadCatalog() {
  const res = await fetch(`${DATA_BASE}/catalog.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`無法載入 catalog.json (${res.status})`);
  state.catalog = await res.json();
  document.getElementById('ver-badge').textContent = `題庫 ${state.catalog.version.slice(0, 8)}`;
  renderCatList();
  updateWrongBadge();
}

async function loadCategoryPool(level, cat) {
  const key = `${level}/${cat}`;
  if (state.cache.has(key)) return state.cache.get(key);
  const res = await fetch(`${DATA_BASE}/${level.toLowerCase()}/${cat}.json`);
  if (!res.ok) throw new Error(`無法載入 ${key}.json (${res.status})`);
  const data = await res.json();
  state.cache.set(key, data);
  return data;
}

function goScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  window.scrollTo(0, 0);
  if (id === 'home') updateWrongBadge();
}

function updateWrongBadge() {
  const el = document.getElementById('wrong-cnt-badge');
  el.textContent = wrongBank.length ? `(${wrongBank.length})` : '';
}

function renderCatList() {
  if (!state.catalog) return;
  const lv = state.catalog.levels[state.level];
  const names = {
    vocab: ['文字・語彙', '單字・語彙'],
    grammar: ['文法', '文法・句型'],
    reorder: ['文の組み立て', '重組句子'],
    reading: ['読解', '閱讀理解'],
  };
  const list = document.getElementById('cat-list');
  list.innerHTML = Object.keys(names)
    .map((k) => {
      let countText = '';
      let isEmpty = false;
      if (k === 'reading') {
        countText = `${lv.reading.passages} 篇（共 ${lv.reading.questions} 題）`;
        isEmpty = lv.reading.passages === 0;
      } else {
        const info = lv[k];
        const detail = info.ai > 0 ? `真題 ${info.real} ＋ AI ${info.ai}` : `真題 ${info.real}`;
        countText = `${info.total} 題（${detail}）`;
        isEmpty = info.total === 0;
      }
      return `
        <div class="cat-card ${isEmpty ? 'empty-cat' : ''}" data-cat="${k}">
          <div>
            <div class="cat-jp">${names[k][0]}</div>
            <div class="cat-zh">${names[k][1]}</div>
            <div class="cat-count">${countText}</div>
          </div>
          <span class="cat-arr">›</span>
        </div>`;
    })
    .join('');

  list.querySelectorAll('.cat-card').forEach((card) => {
    card.addEventListener('click', () => openCategorySetup(card.dataset.cat));
  });
}

async function openCategorySetup(cat) {
  state.cat = cat;
  state.tag = 'ALL';

  if (cat === 'reading') {
    document.getElementById('reading-title').textContent = `${state.level} 読解 / 閱讀理解`;
    const r = state.catalog.levels[state.level].reading;
    document.getElementById('reading-hint').textContent = `短文 ${r.short} · 中文 ${r.mid} · 長文 ${r.long}`;
    goScreen('setup-reading');
    return;
  }

  const names = { vocab: '文字・語彙 / 單字', grammar: '文法 / 句型', reorder: '文の組み立て / 重組' };
  document.getElementById('setup-title').textContent = `${state.level} ${names[cat]}`;

  const pool = await loadCategoryPool(state.level, cat);
  const hasAI = pool.some((q) => q.source === 'ai');
  const aiTab = document.getElementById('ai-tab');
  aiTab.classList.toggle('disabled', !hasAI);
  if (!hasAI && state.src === 'ai') {
    state.src = 'all';
    syncSelection('#src-tabs .src-tab', 'src', 'all');
  }

  renderTagChips(pool);
  updatePoolCountHint(pool);
  goScreen('setup-vgr');
}

function renderTagChips(pool) {
  const tags = Array.from(new Set(pool.flatMap((q) => q.tags || []))).filter(Boolean);
  const wrap = document.getElementById('tag-wrap');
  const box = document.getElementById('tag-chips');
  if (tags.length <= 1) {
    wrap.style.display = 'none';
    state.tag = 'ALL';
    return;
  }
  wrap.style.display = 'block';
  const allChips = ['ALL', ...tags];
  box.innerHTML = allChips
    .map((t) => `<span class="tag-chip ${t === state.tag ? 'sel' : ''}" data-tag="${escapeHtml(t)}">${t === 'ALL' ? '全部範圍' : escapeHtml(t)}</span>`)
    .join('');
  box.querySelectorAll('.tag-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.tag = chip.dataset.tag;
      box.querySelectorAll('.tag-chip').forEach((c) => c.classList.remove('sel'));
      chip.classList.add('sel');
      updatePoolCountHint(pool);
    });
  });
}

function filterPool(pool) {
  return pool.filter((q) => {
    const srcOk = state.src === 'all' || q.source === state.src;
    const tagOk = state.tag === 'ALL' || (q.tags || []).includes(state.tag);
    return srcOk && tagOk;
  });
}

function updatePoolCountHint(pool) {
  const filtered = filterPool(pool);
  document.getElementById('pool-hint').textContent = `符合條件：${filtered.length} 題`;
  document.getElementById('btn-start-quiz').disabled = filtered.length === 0;
}

function syncSelection(selector, dataKey, value) {
  document.querySelectorAll(selector).forEach((el) => {
    el.classList.toggle('sel', el.dataset[dataKey] === String(value));
  });
}

async function startQuiz() {
  state.lastRunner = 'quiz';
  const rawPool = await loadCategoryPool(state.level, state.cat);
  const pool = filterPool(rawPool);
  if (!pool.length) return;
  const n = state.count === 0 ? pool.length : Math.min(state.count, pool.length);
  QS = shuffle(pool).slice(0, n).map((q) => prepareQuestion(q, state.cat));
  beginSession();
}

async function startReading() {
  state.lastRunner = 'reading';
  const passages = await loadCategoryPool(state.level, 'reading');
  const shortP = passages.filter((p) => p.subType === 'short');
  const midP = passages.filter((p) => p.subType === 'mid');
  const longP = passages.filter((p) => p.subType === 'long');

  let chosen = [];
  if (state.readSet === 'A') {
    chosen = [...shuffle(shortP).slice(0, 1), ...shuffle(midP).slice(0, 1)];
  } else if (state.readSet === 'B') {
    chosen = [...shuffle(shortP).slice(0, 2), ...shuffle(longP).slice(0, 1)];
  } else if (state.readSet === 'C') {
    chosen = [...shuffle(shortP).slice(0, 3), ...shuffle(midP).slice(0, 1), ...shuffle(longP).slice(0, 1)];
  } else {
    chosen = shuffle(passages);
  }
  if (!chosen.length) chosen = shuffle(passages).slice(0, 2);

  QS = [];
  chosen.forEach((p) => {
    (p.qs || []).forEach((sq) => {
      QS.push(
        prepareQuestion(sq, 'reading', {
          passage: p.passage,
          passageLabel: p.label || p.subType,
          source: p.source || 'real',
          level: p.level || state.level,
        })
      );
    });
  });
  beginSession();
}

function practiceWrong() {
  if (!wrongBank.length) {
    alert('錯題本是空的！');
    return;
  }
  state.lastRunner = 'wrong';
  state.mode = 'instant';
  QS = shuffle(wrongBank).map((w) => prepareQuestion(w.q, w.cat));
  beginSession();
}

function beginSession() {
  qi = 0;
  correct = 0;
  userAnswers = [];
  goScreen('quiz');
  renderQ();
}

function renderQ() {
  const q = QS[qi];
  const total = QS.length;
  document.getElementById('prog').style.width = `${(qi / total) * 100}%`;
  document.getElementById('q-num').textContent = `${qi + 1}/${total}`;
  document.getElementById('q-id').textContent = q.id || '';

  const bl = { vocab: '語彙', grammar: '文法', reorder: '組立', reading: '読解' };
  document.getElementById('q-badge').textContent = `${q.level || state.level} ${bl[q.catKey] || '読解'}`;
  document.getElementById('q-src-badge').textContent = q.source === 'ai' ? 'AI模擬' : '真題';

  const pw = document.getElementById('passage-wrap');
  if (q.passage) {
    pw.style.display = 'block';
    document.getElementById('passage-label').textContent = `${q.passageLabel || ''}  文章を読んでください`;
    document.getElementById('passage-text').textContent = q.passage;
  } else {
    pw.style.display = 'none';
  }

  const qt = document.getElementById('q-text');
  if (q.hl && q.hl.length > 0 && q.hl !== '（　）' && q.hl !== '★') {
    const escapedQ = escapeHtml(q.q);
    const escapedHl = escapeHtml(q.hl);
    const re = new RegExp(escapedHl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    qt.innerHTML = escapedQ.replace(re, `<span class="q-hl">${escapedHl}</span>`);
  } else {
    qt.textContent = q.q;
  }

  const he = document.getElementById('q-hint-el');
  if (q.hint) {
    he.style.display = 'block';
    he.textContent = q.hint;
  } else {
    he.style.display = 'none';
  }

  const od = document.getElementById('options');
  od.innerHTML = '';
  q.opts.forEach((o, i) => {
    const d = document.createElement('div');
    d.className = 'opt';
    d.innerHTML = `<span class="opt-n">${i + 1}</span><span>${escapeHtml(o)}</span>`;
    d.addEventListener('click', () => (state.mode === 'instant' ? answerInstant(i) : markOpt(d, i)));
    od.appendChild(d);
  });

  const eb = document.getElementById('exp-box');
  eb.style.display = 'none';
  eb.innerHTML = '';

  const rep = document.getElementById('btn-report');
  rep.style.display = 'none';
  rep.textContent = '🚩 複製題號回報';

  const ab = document.getElementById('act-btn');
  ab.className = 'act-btn hidden';
  if (state.mode === 'review') {
    ab.className = 'act-btn';
    ab.textContent = qi + 1 < QS.length ? '次の問題 / 下一題 →' : '完了 / 完成';
    ab.onclick = handleReviewNext;
  }
}

function answerInstant(i) {
  const q = QS[qi];
  if (document.querySelector('.opt.disabled')) return;
  document.querySelectorAll('.opt').forEach((o, idx) => {
    o.classList.add('disabled');
    if (idx === q.ans) o.classList.add('correct');
    else if (idx === i) o.classList.add('wrong');
  });
  userAnswers.push(i);
  if (i === q.ans) {
    correct++;
    if (state.lastRunner === 'wrong') removeWrong(q);
  } else {
    addWrong(q, i, q.catKey);
  }
  showExp(q, i);

  const rep = document.getElementById('btn-report');
  rep.style.display = 'inline-block';
  rep.onclick = () => copyReport(q);

  const ab = document.getElementById('act-btn');
  ab.className = qi + 1 < QS.length ? 'act-btn' : 'act-btn primary';
  ab.textContent = qi + 1 < QS.length ? '次の問題 / 下一題 →' : '結果を見る / 查看結果';
  ab.onclick = qi + 1 < QS.length ? () => { qi++; renderQ(); } : showResult;
}

function showExp(q, chosen) {
  const eb = document.getElementById('exp-box');
  if (!q.exp) {
    eb.style.display = 'none';
    return;
  }
  const ok = chosen === q.ans;
  eb.style.display = 'block';
  eb.innerHTML = `<div class="exp-head ${ok ? 'ok' : 'ng'}">${ok ? '✓' : '✗'} 詳解 / 解説</div><div class="exp-body">${escapeHtml(q.exp)}</div>`;
}

async function copyReport(q) {
  const text = `[JLPT題庫回報] ID=${q.id || 'N/A'} | ${q.q} | 選項=${JSON.stringify(q.opts)}`;
  try {
    await navigator.clipboard.writeText(text);
    document.getElementById('btn-report').textContent = '✓ 已複製題號，可貼給老師回報';
  } catch {
    prompt('請複製以下回報資訊：', text);
  }
}

function markOpt(el, i) {
  document.querySelectorAll('.opt').forEach((o) => {
    o.classList.remove('marked');
    delete o._c;
  });
  el.classList.add('marked');
  el._c = i;
}

function handleReviewNext() {
  let chosen = -1;
  document.querySelectorAll('.opt').forEach((o) => {
    if (o.classList.contains('marked') && o._c !== undefined) chosen = o._c;
  });
  userAnswers.push(chosen);
  const q = QS[qi];
  if (chosen === q.ans) correct++;
  else addWrong(q, chosen, q.catKey);
  qi++;
  if (qi < QS.length) renderQ();
  else buildReview();
}

function wrongKey(q) {
  return q.id || `${q.q}|${q.opts[q.ans]}`;
}

function addWrong(q, chosen, cat) {
  const key = wrongKey(q);
  const entry = { key, q: { ...q }, chosen, cat, level: q.level || state.level, time: Date.now() };
  const idx = wrongBank.findIndex((w) => w.key === key);
  if (idx >= 0) wrongBank[idx] = entry;
  else wrongBank.push(entry);
  saveStorage();
}

function removeWrong(q) {
  const key = wrongKey(q);
  wrongBank = wrongBank.filter((w) => w.key !== key);
  saveStorage();
}

function buildReview() {
  const list = document.getElementById('rev-list');
  list.innerHTML = '';
  QS.forEach((q, i) => {
    const ua = userAnswers[i];
    const ok = ua === q.ans;
    const d = document.createElement('div');
    d.className = `rev-item ${ok ? 'ok' : 'ng'}`;
    const qShort = q.q.length > 60 ? q.q.slice(0, 60) + '…' : q.q;
    d.innerHTML =
      `<div class="rev-q"><span class="q-id">${escapeHtml(q.id || '')}</span> ${escapeHtml(qShort)}</div>` +
      (ok
        ? `<div class="rev-ok">✓ 正解：${escapeHtml(q.opts[q.ans])}</div>`
        : `<div class="rev-ng">✗ あなた：${ua >= 0 ? escapeHtml(q.opts[ua]) : '未回答'}</div><div class="rev-ok" style="margin-top:4px;">正解：${escapeHtml(q.opts[q.ans])}</div>`) +
      (q.exp ? `<div class="rev-exp">${escapeHtml(q.exp)}</div>` : '');
    list.appendChild(d);
  });
  goScreen('review');
}

function showResult() {
  const total = QS.length;
  const pct = total ? Math.round((correct / total) * 100) : 0;
  document.getElementById('res-emoji').textContent = pct >= 80 ? '🎉' : pct >= 60 ? '📚' : '💪';
  document.getElementById('res-pct').textContent = `${pct}%`;
  document.getElementById('res-msg').textContent =
    pct >= 80 ? 'すばらしい！素晴らしい成績！' : pct >= 60 ? 'よくできました！もう少し！' : '頑張れ！練習を続けよう！';
  document.getElementById('sv-ok').textContent = correct;
  document.getElementById('sv-ng').textContent = total - correct;
  document.getElementById('sv-tot').textContent = total;
  if (total > 0) {
    histBank.push({ cat: state.cat, level: state.level, correct, total, pct, time: Date.now() });
    saveStorage();
  }
  goScreen('result');
}

function renderStats() {
  const catKeys = ['vocab', 'grammar', 'reorder', 'reading'];
  const catZh = { vocab: '單字', grammar: '文法', reorder: '重組', reading: '閱讀' };
  const bars = document.getElementById('cat-bars');
  bars.innerHTML = '';
  let hasData = false;
  catKeys.forEach((k) => {
    const h = histBank.filter((x) => x.cat === k);
    if (!h.length) return;
    hasData = true;
    const avg = Math.round(h.reduce((s, x) => s + x.pct, 0) / h.length);
    const cnt = h.reduce((s, x) => s + x.total, 0);
    bars.innerHTML += `<div class="bar-row"><span class="bar-label">${catZh[k]}</span><div class="bar-track"><div class="bar-fill" style="width:${avg}%"></div></div><span class="bar-pct">${avg}%</span></div><div class="bar-sub">累計 ${cnt} 題 · ${h.length} 回練習</div>`;
  });
  if (!hasData) bars.innerHTML = '<div style="font-size:14px;color:#999;padding:16px 0;">尚無資料，先去練習看看！</div>';

  const hist = document.getElementById('hist-list');
  hist.innerHTML = '';
  const catJp = { vocab: '語彙', grammar: '文法', reorder: '組立', reading: '読解' };
  if (!histBank.length) {
    hist.innerHTML = '<div style="font-size:14px;color:#999;padding:16px 0;">尚無記錄</div>';
    return;
  }
  [...histBank]
    .reverse()
    .slice(0, 20)
    .forEach((h) => {
      const d = new Date(h.time);
      const ds = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
      hist.innerHTML += `<div class="hist-item"><div class="hist-l"><div class="hj"><span class="lv-badge">${h.level || 'N3'}</span>${catJp[h.cat] || h.cat} · ${ds}</div><div class="hz">${h.correct}／${h.total} 正解</div></div><div class="hist-pct" style="color:${h.pct >= 70 ? '#3B6D11' : '#A32D2D'}">${h.pct}%</div></div>`;
    });
}

function renderWrong() {
  const list = document.getElementById('wrong-list');
  list.innerHTML = '';
  if (!wrongBank.length) {
    list.innerHTML = '<div class="empty">間違いはありません！<br>錯題本是空的 🎉</div>';
    return;
  }
  const catZh = { vocab: '單字', grammar: '文法', reorder: '重組', reading: '閱讀' };
  [...wrongBank].reverse().forEach((w) => {
    const d = document.createElement('div');
    d.className = 'wrong-item';
    const qShort = w.q.q.length > 80 ? w.q.q.slice(0, 80) + '…' : w.q.q;
    d.innerHTML = `
      <div class="wrong-meta">
        <span><span class="lv-badge">${escapeHtml(w.level || '')}</span>${catZh[w.cat] || w.cat} · ${escapeHtml(w.q.id || '')}</span>
        <button class="wrong-del" data-key="${escapeHtml(w.key)}">移除</button>
      </div>
      <div class="wrong-q">${escapeHtml(qShort)}</div>
      <div class="wrong-ok">正解：${escapeHtml(w.q.opts[w.q.ans])}</div>
      ${w.chosen >= 0 ? `<div class="wrong-ng">あなたの答え：${escapeHtml(w.q.opts[w.chosen])}</div>` : ''}
      ${w.q.exp ? `<div class="rev-exp">${escapeHtml(w.q.exp)}</div>` : ''}`;
    d.querySelector('.wrong-del').addEventListener('click', () => {
      wrongBank = wrongBank.filter((x) => x.key !== w.key);
      saveStorage();
      renderWrong();
      updateWrongBadge();
    });
    list.appendChild(d);
  });
}

function bindEvents() {
  document.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => goScreen(btn.dataset.go));
  });

  document.querySelectorAll('#level-row .pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.level = pill.dataset.lv;
      syncSelection('#level-row .pill', 'lv', state.level);
      renderCatList();
    });
  });

  document.querySelectorAll('#src-tabs .src-tab').forEach((tab) => {
    tab.addEventListener('click', async () => {
      if (tab.classList.contains('disabled')) return;
      state.src = tab.dataset.src;
      syncSelection('#src-tabs .src-tab', 'src', state.src);
      const pool = await loadCategoryPool(state.level, state.cat);
      updatePoolCountHint(pool);
    });
  });

  document.querySelectorAll('.mode-grid .mode-card').forEach((card) => {
    card.addEventListener('click', () => {
      state.mode = card.dataset.mode;
      document.querySelectorAll('.mode-grid .mode-card').forEach((m) => {
        m.classList.toggle('sel', m.dataset.mode === state.mode);
      });
    });
  });

  document.querySelectorAll('#count-list .count-card').forEach((card) => {
    card.addEventListener('click', () => {
      state.count = Number(card.dataset.count);
      syncSelection('#count-list .count-card', 'count', state.count);
    });
  });

  document.querySelectorAll('#read-set-list .count-card').forEach((card) => {
    card.addEventListener('click', () => {
      state.readSet = card.dataset.rset;
      syncSelection('#read-set-list .count-card', 'rset', state.readSet);
    });
  });

  document.getElementById('btn-start-quiz').addEventListener('click', startQuiz);
  document.getElementById('btn-start-reading').addEventListener('click', startReading);
  document.getElementById('btn-show-result').addEventListener('click', showResult);
  document.getElementById('btn-retry').addEventListener('click', () => {
    if (state.lastRunner === 'reading') startReading();
    else if (state.lastRunner === 'wrong') practiceWrong();
    else startQuiz();
  });
  document.getElementById('btn-stats').addEventListener('click', () => { renderStats(); goScreen('stats'); });
  document.getElementById('btn-wrong').addEventListener('click', () => { renderWrong(); goScreen('wrong'); });
  document.getElementById('btn-practice-wrong').addEventListener('click', practiceWrong);
}

bindEvents();
loadCatalog().catch((err) => {
  document.getElementById('cat-list').innerHTML = `<div class="loading-box">載入失敗：${escapeHtml(err.message)}<br>請透過本機伺服器開啟（例如 python -m http.server）</div>`;
});
