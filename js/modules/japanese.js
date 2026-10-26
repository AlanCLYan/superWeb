// =============================================
// 功能模組：日文學習（零基礎）
//   內容：js/data/japanese.json
//     階段一 平假名 → 階段二 片假名 → 階段三 生活單字 → 階段四 入門文法
//   學習方式：每天「新學幾個＋複習到期的」，用間隔複習（答對越多次，隔越久才再出現）
//   發音：使用裝置內建的日文語音（iPhone、Android、電腦的瀏覽器都有）
//   進度存在試算表 japanese 工作表，手機、電腦同步
//
//   #/japanese               學習首頁（今日學習＋學習路徑）
//   #/japanese/study         今日學習
//   #/japanese/study/h1      只學某個單元
//   #/japanese/unit/h1       單元說明
//   #/japanese/kana          五十音表（#/japanese/kana/k 片假名）
//   #/japanese/words         單字表
//   #/japanese/grammar       文法課
// =============================================
(() => {
  const { esc } = Portal;
  const DATA_URL = 'js/data/japanese.json?v=20261026';
  const SHEET = 'japanese';
  const INTERVALS = [0, 1, 2, 4, 7, 15, 30]; // 第幾級 → 幾天後再複習
  const MASTER_BOX = 5;                      // 到第 5 級（連續在 1、2、4、7 天後都答對）算熟記
  const BATCH = 5;                           // 每 5 個新字先看字卡，再一起測驗
  const PREF_KEY = 'superWeb-jp-prefs';
  const STAGE_NO = ['一', '二', '三', '四'];
  const GRAM_COST = 3;                       // 文法題比較花時間，一題算 3 個新學名額

  // ---------- 小工具 ----------
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date());
  const addDays = (d, n) => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const ja = (s, cls = '') => `<span lang="ja" class="${cls}">${esc(s)}</span>`;

  // 羅馬拼音比對：si/shi、tu/tsu、hu/fu、zi/ji、sya/sha、nn/n、wo/o 都算對
  function canon(s) {
    return String(s).toLowerCase().replace(/[^a-z]/g, '')
      .replace(/nn/g, 'n').replace(/sy/g, 'sh').replace(/cy|ty/g, 'ch').replace(/jy|zy/g, 'j')
      .replace(/si/g, 'shi').replace(/ti/g, 'chi').replace(/tu/g, 'tsu').replace(/(^|[^sc])hu/g, '$1fu')
      .replace(/zi|di/g, 'ji').replace(/du/g, 'zu').replace(/^wo$/, 'o');
  }

  // 長得像、容易搞混的假名（出選擇題時優先當作干擾選項）
  const CONFUSE = ['さちき', 'ぬめあお', 'ねれわ', 'るろ', 'はほけ', 'いこりけ', 'うつらろ', 'しつ', 'まもほ', 'ゆよ', 'たなに',
    'シツミ', 'ソンリ', 'クケタワ', 'ウワフラ', 'ヌスメ', 'コユロ', 'チテナ', 'ノメ', 'アマ', 'カセ'];

  // ---------- 發音（裝置內建語音） ----------
  const Speech = {
    voice: null, loaded: false,
    init() {
      if (!('speechSynthesis' in window)) return;
      const pick = () => {
        const voices = speechSynthesis.getVoices();
        if (!voices.length) return;
        const jaVoices = voices.filter(v => /^ja/i.test(v.lang));
        this.voice = jaVoices.find(v => /Google|Kyoko|O-ren|Nanami|Haruka|Ayumi/i.test(v.name)) || jaVoices[0] || null;
        this.loaded = true;
      };
      pick();
      speechSynthesis.addEventListener?.('voiceschanged', pick);
    },
    // iPhone 要先在「點擊」當下播放過一次，之後自動播放才會有聲音
    unlocked: false,
    unlock() {
      if (this.unlocked || !('speechSynthesis' in window)) return;
      this.unlocked = true;
      try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'ja-JP'; speechSynthesis.speak(u); } catch { /* 忽略 */ }
    },
    // 語音清單還沒載入時先當作可以用；載入後確定沒有日文語音才停用
    ok() { return 'speechSynthesis' in window && (!this.loaded || !!this.voice); },
    say(text, rate = 0.85) {
      if (!this.ok() || !text) return;
      const clean = String(text).replace(/（[^）]*）|\([^)]*\)|[～＿]/g, '').trim();
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = 'ja-JP';
        if (this.voice) u.voice = this.voice;
        u.rate = rate;
        speechSynthesis.speak(u);
      } catch { /* 無法播放時忽略 */ }
    }
  };
  Speech.init();

  const sayBtn = (text, label = '🔊') => `<button class="jp-say" type="button" data-say="${esc(text)}" aria-label="播放發音">${label}</button>`;

  Portal.register({
    id: 'japanese',
    name: '日文學習',
    icon: '🇯🇵',
    description: '零基礎開始：五十音、生活單字到入門文法，每天新學加間隔複習，附發音。',

    data: null, byId: null, unitById: null, kanaPair: null,
    progress: null, loadedAt: 0,
    dirty: new Map(), flushTimer: null, queue: Promise.resolve(), syncError: false,
    session: null,
    wordFilter: { q: '', unit: 'all', limit: 100 },
    keyHandler: null,

    // ---------- 資料 ----------
    async load(force = false) {
      if (!this.data) {
        const res = await fetch(DATA_URL);
        if (!res.ok) throw new Error('讀取日文學習資料失敗');
        this.data = await res.json();
        this.byId = new Map(this.data.items.map(i => [i.id, i]));
        this.unitById = new Map(this.data.units.map(u => [u.id, u]));
        // 平假名 ↔ 片假名對照（同一個位置）
        this.kanaPair = new Map();
        for (let n = 1; n <= 7; n++) {
          const h = this.unitById.get(`h${n}`).items, k = this.unitById.get(`k${n}`).items;
          h.forEach((id, i) => { this.kanaPair.set(id, k[i]); this.kanaPair.set(k[i], id); });
        }
        this.setupGlobal();
      }
      if (force || !this.progress || Date.now() - this.loadedAt > 60000) {
        const rows = await DataStore.get(SHEET).catch(() => null);
        if (rows) {
          const map = new Map(rows.map(r => [String(r.id), r]));
          for (const [id, r] of this.dirty) map.set(id, r);   // 還沒同步上去的以本機為準
          this.progress = map;
          this.loadedAt = Date.now();
        } else if (!this.progress) {
          this.progress = new Map();
        }
      }
    },

    setupGlobal() {
      // 離開頁面或切換頁面時，把還沒同步的進度送出去
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(); });
      window.addEventListener('hashchange', () => {
        this.flush();
        if (!location.hash.startsWith('#/japanese')) window.speechSynthesis?.cancel();
      });
      document.addEventListener('keydown', e => {
        if (!this.keyHandler || !location.hash.startsWith('#/japanese/study')) return;
        if (e.target.matches('input, select, textarea') && e.key !== 'Enter') return;
        this.keyHandler(e);
      });
      document.addEventListener('click', e => {
        if (location.hash.startsWith('#/japanese') || e.target.closest('a[href^="#/japanese"]')) Speech.unlock();
        const b = e.target.closest('[data-say]');
        if (b && location.hash.startsWith('#/japanese')) { e.preventDefault(); Speech.say(b.dataset.say); }
      });
    },

    save(row) {
      this.progress.set(row.id, row);
      this.dirty.set(row.id, { ...row });
      clearTimeout(this.flushTimer);
      if (this.dirty.size >= 8) this.flush();
      else this.flushTimer = setTimeout(() => this.flush(), 4000);
    },

    flush() {
      clearTimeout(this.flushTimer);
      if (!this.dirty.size) return this.queue;
      const rows = [...this.dirty.values()];
      this.dirty.clear();
      this.queue = this.queue.then(() => DataStore.updateMany(SHEET, rows)).then(() => { this.syncError = false; }).catch(err => {
        rows.forEach(r => { if (!this.dirty.has(r.id)) this.dirty.set(r.id, r); });
        if (!this.syncError) { this.syncError = true; alert(`日文學習進度同步失敗：${err.message}\n（進度先留在這台裝置，稍後會再試一次）`); }
      });
      return this.queue;
    },

    prefs() {
      let p = {};
      try { p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch { /* 忽略 */ }
      return { daily: 10, romaji: true, ...p };
    },
    setPref(k, v) {
      const p = this.prefs(); p[k] = v;
      try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* 忽略 */ }
    },

    // ---------- 進度統計 ----------
    statusOf(id) {
      const r = this.progress.get(id);
      if (!r) return 'new';
      return Number(r.box) >= MASTER_BOX ? 'done' : 'learning';
    },
    unitStats(u) {
      let done = 0, learning = 0;
      for (const id of u.items) { const s = this.statusOf(id); if (s === 'done') done++; else if (s === 'learning') learning++; }
      return { done, learning, seen: done + learning, total: u.items.length };
    },
    totals() {
      const t = today();
      let done = 0, learning = 0, due = 0, newToday = 0;
      for (const it of this.data.items) {
        const r = this.progress.get(it.id);
        if (!r) continue;
        if (Number(r.box) >= MASTER_BOX) done++; else learning++;
        if (r.nextReview && r.nextReview <= t) due++;
        if (r.addedAt === t) newToday += it.t === 'gram' ? GRAM_COST : 1;
      }
      return { done, learning, due, newToday, total: this.data.items.length };
    },
    // 依學習路徑順序，第一個還有沒學過項目的單元
    currentUnit() {
      return this.data.units.find(u => u.items.some(id => !this.progress.has(id))) || null;
    },
    unitLabel(u) {
      const st = this.data.stages.find(s => s.id === u.stage);
      return `${st.name}・${u.name}`;
    },

    async summary() {
      await this.load();
      const t = this.totals();
      const seen = t.done + t.learning;
      if (!seen) return '從平假名「あ」開始 →';
      return t.due
        ? `待複習 <strong>${t.due}</strong>・已學 ${seen} / ${t.total}`
        : `<span class="good">今天的複習完成 ✓</span>・已學 ${seen} / ${t.total}`;
    },

    // ---------- 頁面 ----------
    async render(root) {
      const parts = location.hash.replace(/^#\/?/, '').split('/');
      const view = parts[1] || '';
      const arg = parts[2] || '';
      await this.load();
      this.keyHandler = null;

      if (view === 'study') return this.renderStudy(root, arg);

      const tabKey = view === 'unit' ? '' : view;
      const tab = (href, label, key) => `<a class="tab ${tabKey === key ? 'active' : ''}" href="#/japanese${href}">${label}</a>`;
      root.innerHTML = `
        ${Portal.demoBanner()}
        <div class="page-head"><h1>🇯🇵 日文學習</h1></div>
        <nav class="tabs en-tabs" aria-label="日文學習分頁">
          ${tab('', '學習', '')}
          ${tab('/kana', '五十音', 'kana')}
          ${tab('/words', '單字', 'words')}
          ${tab('/grammar', '文法', 'grammar')}
        </nav>
        <div id="jp-view"></div>`;
      const box = root.querySelector('#jp-view');
      if (view === 'unit') return this.renderUnit(box, arg);
      if (view === 'kana') return this.renderKana(box, arg === 'k' ? 'k' : 'h');
      if (view === 'words') return this.renderWords(box);
      if (view === 'grammar') return this.renderGrammar(box);
      return this.renderHome(box);
    },

    statBar(done, learning, total, big = false) {
      const pct = n => `${total ? (n / total) * 100 : 0}%`;
      return `<span class="jp-bar${big ? ' big' : ''}" role="img" aria-label="熟記 ${done}、學習中 ${learning}、共 ${total}">
        <span class="done" style="width:${pct(done)}"></span><span class="learning" style="width:${pct(learning)}"></span></span>`;
    },

    renderHome(box) {
      const t = this.totals();
      const p = this.prefs();
      const cur = this.currentUnit();
      const newLeft = Math.max(0, p.daily - t.newToday);
      const seen = t.done + t.learning;
      const canStudy = t.due > 0 || (newLeft > 0 && cur);

      box.innerHTML = `
        <section class="card jp-today">
          <div class="jp-today-main">
            <h2>${seen ? '今日學習' : '從零開始學日文'}</h2>
            ${seen ? `
              <p class="jp-today-nums">
                <span><strong>${t.due}</strong> 待複習</span>
                <span><strong>${Math.min(t.newToday, p.daily)}</strong> / ${p.daily} 今天新學</span>
              </p>` : `
              <p>每天 15～20 分鐘：先看新字卡、聽發音，再做小測驗。學過的字會在 1、2、4、7、15、30 天後自動排入複習，答錯就從頭再來。</p>`}
            <p class="muted small">${cur ? `目前單元：${esc(this.unitLabel(cur))}` : '所有單元都學過了，接下來持續複習就好 🎉'}</p>
          </div>
          <div class="jp-today-act">
            ${canStudy
              ? `<a class="btn btn-big" href="#/japanese/study">${seen ? '開始今日學習' : '開始學習'}</a>`
              : `<p class="good jp-done-msg">今天的進度完成了 ✓</p>${cur ? `<a class="btn btn-ghost" href="#/japanese/study/${cur.id}">再多學幾個</a>` : ''}`}
            <label class="small muted jp-daily">每天新學
              <select id="jp-daily">${[5, 10, 15, 20].map(n => `<option value="${n}" ${p.daily === n ? 'selected' : ''}>${n}</option>`).join('')}</select> 個
            </label>
          </div>
        </section>
        ${Speech.ok() ? '' : '<div class="warn">這個瀏覽器沒有日文語音，聽力題會自動略過。iPhone 可到「設定 → 輔助使用 → 朗讀內容 → 聲音 → 日文」下載語音。</div>'}

        <div class="jp-overall">
          ${this.statBar(t.done, t.learning, t.total, true)}
          <p class="tg-legend small">
            <span><i class="done"></i>熟記 ${t.done}</span><span><i class="learning"></i>學習中 ${t.learning}</span>
            <span><i></i>未學 ${t.total - seen}</span>
          </p>
        </div>

        <h2 class="jp-sec">學習路徑</h2>
        <ol class="jp-path">
          ${this.data.stages.map((st, si) => {
            const units = st.units.map(id => this.unitById.get(id));
            const total = units.reduce((a, u) => a + u.items.length, 0);
            const ss = units.map(u => this.unitStats(u));
            const done = ss.reduce((a, s) => a + s.done, 0), learning = ss.reduce((a, s) => a + s.learning, 0);
            return `
              <li class="jp-stage card">
                <div class="jp-stage-head">
                  <span class="jp-stage-icon" lang="ja">${esc(st.icon)}</span>
                  <div class="jp-stage-text">
                    <h3>階段${STAGE_NO[si]}　${esc(st.name)}<span class="muted small">${esc(st.weeks)}</span></h3>
                    <p class="muted small">${esc(st.desc)}</p>
                  </div>
                </div>
                ${this.statBar(done, learning, total)}
                <ul class="jp-units">
                  ${units.map((u, i) => {
                    const s = ss[i];
                    const state = s.done === s.total ? 'done' : (cur && cur.id === u.id) ? 'current' : s.seen ? 'started' : '';
                    return `<li><a class="jp-unit ${state}" href="#/japanese/unit/${u.id}">
                      <span class="jp-unit-name" lang="ja">${esc(u.name)}</span>
                      <span class="jp-unit-side">${state === 'current' ? '<span class="tag">進行中</span>' : ''}
                        <span class="muted small">${s.seen}/${s.total}</span></span>
                      ${this.statBar(s.done, s.learning, s.total)}
                    </a></li>`;
                  }).join('')}
                </ul>
              </li>`;
          }).join('')}
        </ol>
        <p class="muted small credit">建議順序由上往下；也可以點任何單元直接學。學完四個階段，大約是日本語能力試驗 N5 的入門範圍。</p>`;

      box.querySelector('#jp-daily').onchange = e => { this.setPref('daily', Number(e.target.value)); this.renderHome(box); };
    },

    // ---------- 單元頁 ----------
    renderUnit(box, uid) {
      const u = this.unitById.get(uid);
      if (!u) { box.innerHTML = '<div class="error">找不到這個單元。</div>'; return; }
      const st = this.data.stages.find(s => s.id === u.stage);
      const s = this.unitStats(u);
      const items = u.items.map(id => this.byId.get(id));
      const idx = this.data.units.indexOf(u);
      const next = this.data.units[idx + 1], prev = this.data.units[idx - 1];
      const hasDueOrNew = items.some(it => { const r = this.progress.get(it.id); return !r || (r.nextReview && r.nextReview <= today()); });

      let preview = '';
      if (items[0].t === 'kana') {
        preview = `<div class="jp-chips">${items.map(it => `<button class="jp-chip ${this.statusOf(it.id)}" data-say="${esc(it.ch)}" lang="ja">${esc(it.ch)}<small>${esc(it.ro)}</small></button>`).join('')}</div>`;
      } else if (items[0].t === 'pair') {
        preview = `<ul class="jp-wordlist">${items.filter((_, i) => i % 2 === 0).map(it => {
          const b = this.byId.get(`p:${it.vs}`);
          return `<li class="jp-pairrow">${[it, b].map(x => `<span class="jp-pairone">${sayBtn(x.ch)}<span><b lang="ja">${esc(x.ch)}</b> <span class="muted small">${esc(x.ro)}</span><br><span class="small">${esc(x.zh)}</span></span></span>`).join('<span class="muted">／</span>')}</li>`;
        }).join('')}</ul>`;
      } else if (items[0].t === 'word') {
        preview = `<ul class="jp-wordlist">${items.map(it => this.wordRow(it)).join('')}</ul>`;
      }

      box.innerHTML = `
        <p class="small"><a href="#/japanese">← 學習路徑</a></p>
        <section class="card jp-unit-card">
          <p class="muted small">階段${STAGE_NO[this.data.stages.indexOf(st)]}・${esc(st.name)}</p>
          <h2 class="jp-unit-title" lang="ja">${esc(u.name)}</h2>
          <div class="jp-unit-prog">${this.statBar(s.done, s.learning, s.total)}<span class="muted small">熟記 ${s.done}・學習中 ${s.learning}・共 ${s.total}</span></div>
          ${this.lessonHtml(u)}
          ${preview ? `<h3 class="jp-sub">${items[0].t === 'kana' ? '本單元假名（點一下聽發音）' : '本單元內容'}</h3>${preview}` : ''}
          <div class="jp-unit-actions">
            <a class="btn btn-big" href="#/japanese/study/${u.id}">${s.seen === 0 ? '開始學這個單元' : hasDueOrNew ? '繼續學這個單元' : '再練習一次'}</a>
          </div>
        </section>
        <nav class="jp-pager small">
          ${prev ? `<a href="#/japanese/unit/${prev.id}">← ${esc(prev.name)}</a>` : '<span></span>'}
          ${next ? `<a href="#/japanese/unit/${next.id}">${esc(next.name)} →</a>` : '<span></span>'}
        </nav>`;
    },

    lessonHtml(u) {
      return `
        <div class="jp-lesson">
          ${u.point ? `<p class="jp-point">${ja(u.point)} ${sayBtn(u.point)}</p>` : ''}
          ${(u.lesson || []).map(p => `<p>${md(p)}</p>`).join('')}
          ${u.ex ? `<h3 class="jp-sub">例句</h3><ul class="jp-examples">${u.ex.map(e => `
            <li>${sayBtn(e.jp || e.kana)}<div>
              <p class="jp-ex-kana" lang="ja">${esc(e.kana)}</p>
              ${e.jp ? `<p class="jp-ex-jp muted small" lang="ja">漢字：${esc(e.jp)}</p>` : ''}
              <p class="small">${esc(e.zh)}</p></div></li>`).join('')}</ul>` : ''}
        </div>`;
    },

    wordRow(it) {
      const p = this.prefs();
      return `<li class="jp-word ${this.statusOf(it.id)}">
        ${sayBtn(it.kana)}
        <div class="jp-word-main">
          <p><b class="jp-word-kana" lang="ja">${esc(it.kana)}</b>${it.jp ? ` <span class="muted" lang="ja">${esc(it.jp)}</span>` : ''}${p.romaji ? ` <span class="muted small">${esc(it.ro)}</span>` : ''}</p>
          <p class="small">${esc(it.zh)}${it.note ? `<span class="muted">　${esc(it.note)}</span>` : ''}</p>
        </div>
        <span class="jp-dot" title="${{ done: '熟記', learning: '學習中', new: '未學' }[this.statusOf(it.id)]}"></span>
      </li>`;
    },

    // ---------- 五十音表 ----------
    renderKana(box, script) {
      const unitsOf = n => this.unitById.get(`${script}${n}`).items.map(id => this.byId.get(id));
      const seion = [1, 2, 3, 4, 5].flatMap(unitsOf);
      // 依五十音排列，空格補在 や行、わ行
      const layout = [];
      seion.forEach(it => {
        const ro = it.ro;
        if (ro === 'yu' || ro === 'yo') layout.push(null);
        if (ro === 'wo') layout.push(null, null, null);
        if (ro === 'n') layout.push(null, null, null, null);
        layout.push(it);
      });
      const cell = it => it
        ? `<button class="jp-cell ${this.statusOf(it.id)}" data-kana="${esc(it.id)}"><span lang="ja">${esc(it.ch)}</span><small>${esc(it.ro)}</small></button>`
        : '<span class="jp-cell empty"></span>';
      box.innerHTML = `
        <div class="toolbar">
          <div class="tabs">
            <a class="tab ${script === 'h' ? 'active' : ''}" href="#/japanese/kana">平假名</a>
            <a class="tab ${script === 'k' ? 'active' : ''}" href="#/japanese/kana/k">片假名</a>
          </div>
          <p class="tg-legend small jp-kana-legend"><span><i class="done"></i>熟記</span><span><i class="learning"></i>學習中</span><span><i></i>未學</span></p>
        </div>
        <p class="muted small">點一下假名可以聽發音、看字源。</p>
        <h3 class="jp-sub">清音</h3>
        <div class="jp-grid five">${layout.map(cell).join('')}</div>
        <h3 class="jp-sub">濁音・半濁音</h3>
        <div class="jp-grid five">${unitsOf(6).map(cell).join('')}</div>
        <h3 class="jp-sub">拗音</h3>
        <div class="jp-grid three">${unitsOf(7).map(cell).join('')}</div>
        <div class="jp-detail" id="jp-detail" hidden></div>`;

      const detail = box.querySelector('#jp-detail');
      box.querySelectorAll('[data-kana]').forEach(b => b.onclick = () => {
        const it = this.byId.get(b.dataset.kana);
        const pair = this.byId.get(this.kanaPair.get(it.id));
        Speech.say(it.ch);
        box.querySelectorAll('.jp-cell.active').forEach(c => c.classList.remove('active'));
        b.classList.add('active');
        detail.hidden = false;
        detail.innerHTML = `
          <span class="jp-detail-ch" lang="ja">${esc(it.ch)}</span>
          <div class="jp-detail-body">
            <p><strong>${esc(it.ro)}</strong>${pair ? `　<span class="muted">${script === 'h' ? '片假名' : '平假名'}</span> <span lang="ja">${esc(pair.ch)}</span>` : ''}${it.src ? `　<span class="muted">字源</span> ${esc(it.src)}` : ''}</p>
            ${it.tip ? `<p class="small muted">${esc(it.tip)}</p>` : ''}
          </div>
          ${sayBtn(it.ch)}
          <button class="icon-btn" id="jp-detail-x" aria-label="關閉">✕</button>`;
        detail.querySelector('#jp-detail-x').onclick = () => { detail.hidden = true; b.classList.remove('active'); };
      });
    },

    // ---------- 單字表 ----------
    renderWords(box) {
      const f = this.wordFilter;
      const wordUnits = this.data.units.filter(u => u.items.some(id => this.byId.get(id).t === 'word'));
      const q = f.q.trim().toLowerCase();
      const list = wordUnits.filter(u => f.unit === 'all' || f.unit === u.id)
        .flatMap(u => u.items.map(id => this.byId.get(id)))
        .filter(it => !q || `${it.kana} ${it.jp || ''} ${it.ro} ${it.zh} ${it.note || ''}`.toLowerCase().includes(q));
      const shown = list.slice(0, f.limit);
      const p = this.prefs();
      box.innerHTML = `
        <div class="toolbar">
          <input id="jq" class="search" type="search" placeholder="搜尋假名、中文或拼音…" value="${esc(f.q)}">
          <select id="ju">
            <option value="all">全部單元</option>
            ${wordUnits.map(u => `<option value="${u.id}" ${f.unit === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
          </select>
          <label class="toggle small"><input type="checkbox" id="jr" ${p.romaji ? 'checked' : ''}> 顯示拼音</label>
          <span class="muted small">${list.length} 個</span>
        </div>
        <ul class="jp-wordlist">${shown.map(it => this.wordRow(it)).join('') || '<li class="muted">沒有符合條件的單字。</li>'}</ul>
        ${list.length > shown.length ? `<div class="more"><button class="btn btn-ghost" id="jmore">顯示更多（還有 ${list.length - shown.length} 個）</button></div>` : ''}`;

      let timer;
      box.querySelector('#jq').addEventListener('input', e => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          f.q = e.target.value; f.limit = 100;
          this.renderWords(box);
          const again = box.querySelector('#jq');
          again.focus(); again.setSelectionRange(again.value.length, again.value.length);
        }, 250);
      });
      box.querySelector('#ju').onchange = e => { f.unit = e.target.value; f.limit = 100; this.renderWords(box); };
      box.querySelector('#jr').onchange = e => { this.setPref('romaji', e.target.checked); this.renderWords(box); };
      const more = box.querySelector('#jmore');
      if (more) more.onclick = () => { f.limit += 100; this.renderWords(box); };
    },

    // ---------- 文法課 ----------
    renderGrammar(box) {
      const st = this.data.stages.find(s => s.id === 's4');
      box.innerHTML = `
        <p class="muted small">建議學完平假名、片假名與部分生活單字後再開始。每課先看說明和例句，再做練習題。</p>
        <ol class="jp-glist">
          ${st.units.map(id => {
            const u = this.unitById.get(id);
            const s = this.unitStats(u);
            const read = this.progress.has(`L:${u.id}`);
            return `<li><a class="card jp-gitem" href="#/japanese/unit/${u.id}">
              <span class="jp-gno">${esc(u.id.slice(1))}</span>
              <div><h3 lang="ja">${esc(u.name)}</h3><p class="muted small" lang="ja">${esc(u.point)}</p></div>
              <span class="small ${s.done === s.total ? 'good' : 'muted'}">${s.done === s.total ? '熟記 ✓' : read ? `練習 ${s.seen}/${s.total}` : '未開始'}</span>
            </a></li>`;
          }).join('')}
        </ol>`;
    },

    // ---------- 學習流程 ----------
    buildSession(unitId) {
      const t = today();
      const p = this.prefs();
      const inUnit = id => !unitId || this.byId.get(id).unit === unitId;
      const due = shuffle([...this.progress.values()]
        .filter(r => this.byId.has(r.id) && r.nextReview && r.nextReview <= t && inUnit(r.id))
        .sort((a, b) => String(a.nextReview).localeCompare(String(b.nextReview)))
        .slice(0, 60).map(r => r.id));

      // 新學的項目：指定單元就從該單元拿（最多 10 個）；今日學習則依路徑順序，扣掉今天已經學過的數量
      let limit = unitId ? 10 : Math.max(0, p.daily - this.totals().newToday);
      const fresh = [];
      let used = 0;
      pick: for (const u of this.data.units) {
        if (unitId && u.id !== unitId) continue;
        for (const id of u.items) {
          if (this.progress.has(id)) continue;
          const cost = this.byId.get(id).t === 'gram' ? GRAM_COST : 1;
          if (limit <= 0 || (used > 0 && used + cost > limit)) break pick;
          fresh.push(id); used += cost;
        }
      }

      const steps = [];
      let practice = false;
      if (!due.length && !fresh.length && unitId) {
        // 這個單元都學過、也沒有到期的：自由練習（不影響複習排程）
        practice = true;
        const u = this.unitById.get(unitId);
        shuffle(u.items).slice(0, 20).forEach(id => steps.push({ k: 'quiz', id, practice: true }));
        if (u.lesson && u.stage === 's4') steps.unshift({ k: 'lesson', unit: unitId, review: true });
      } else {
        const lessonsShown = new Set();
        const reviews = [...due];
        for (let i = 0; i < fresh.length; i += BATCH) {
          const batch = fresh.slice(i, i + BATCH);
          for (const id of batch) {
            const it = this.byId.get(id);
            if (!lessonsShown.has(it.unit) && !this.progress.has(`L:${it.unit}`) && this.unitById.get(it.unit).lesson) {
              lessonsShown.add(it.unit);
              steps.push({ k: 'lesson', unit: it.unit });
            }
            if (it.t !== 'gram') steps.push({ k: 'intro', id });
          }
          shuffle(batch).forEach(id => steps.push({ k: 'quiz', id, fresh: true }));
          reviews.splice(0, BATCH).forEach(id => steps.push({ k: 'quiz', id }));
        }
        reviews.forEach(id => steps.push({ k: 'quiz', id }));
      }
      return this.newSession(unitId, steps, { practice, newCount: fresh.length, reviewCount: due.length });
    },

    newSession(unitId, steps, extra = {}) {
      return { unitId, steps, i: 0, date: today(), practice: false, right: 0, total: 0, newCount: 0, reviewCount: 0, answered: null, retried: new Set(), ...extra };
    },

    renderStudy(root, unitId) {
      const s = this.session;
      const key = unitId || '';
      // 換了單元、已經結束、或是隔天回來，就重新排今天的題目
      if (!s || s.unitId !== key || s.finishedAt || s.date !== today()) this.session = this.buildSession(key);
      const u = unitId ? this.unitById.get(unitId) : null;
      root.innerHTML = `
        <div class="jp-study-head">
          <a class="small" href="${u ? `#/japanese/unit/${u.id}` : '#/japanese'}">← 結束</a>
          <span class="muted small">${u ? esc(this.unitLabel(u)) : '今日學習'}${this.session.practice ? '・自由練習' : ''}</span>
          <span class="muted small" id="jp-count"></span>
        </div>
        <div class="progress jp-progress"><span id="jp-prog"></span></div>
        <div id="jp-step"></div>`;
      this.renderStep(root);
    },

    renderStep(root) {
      const s = this.session;
      const box = root.querySelector('#jp-step');
      if (!box) return;
      const n = s.steps.length;
      root.querySelector('#jp-prog').style.width = `${n ? (Math.min(s.i, n) / n) * 100 : 100}%`;
      root.querySelector('#jp-count').textContent = n ? `${Math.min(s.i + 1, n)} / ${n}` : '';
      this.keyHandler = null;
      if (s.i >= n) return this.renderDone(box, root);
      const step = s.steps[s.i];
      if (step.k === 'lesson') return this.renderLessonStep(box, root, step);
      if (step.k === 'intro') return this.renderIntro(box, root, step);
      return this.renderQuiz(box, root, step);
    },

    advance(root) {
      this.session.i++;
      this.session.answered = null;
      this.renderStep(root);
      window.scrollTo(0, 0);
    },

    renderLessonStep(box, root, step) {
      const u = this.unitById.get(step.unit);
      box.innerHTML = `
        <section class="card jp-flow">
          <p class="jp-tag">${step.review ? '複習重點' : '新單元'}・${esc(this.unitLabel(u))}</p>
          <h2 class="jp-unit-title" lang="ja">${esc(u.name)}</h2>
          ${this.lessonHtml(u)}
          <button class="btn btn-big" id="jp-next">${u.stage === 's4' ? '開始練習' : '開始'}</button>
        </section>`;
      const go = () => {
        if (!step.review) this.save({ id: `L:${u.id}`, box: '', nextReview: '', correct: '', wrong: '', lastAt: new Date().toISOString(), addedAt: today() });
        this.advance(root);
      };
      box.querySelector('#jp-next').onclick = go;
      this.keyHandler = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    },

    renderIntro(box, root, step) {
      const it = this.byId.get(step.id);
      const u = this.unitById.get(it.unit);
      const p = this.prefs();
      let body = '';
      let speak = '';
      if (it.t === 'kana') {
        const pair = this.byId.get(this.kanaPair.get(it.id));
        speak = it.ch;
        body = `
          <div class="jp-big" lang="ja">${esc(it.ch)}</div>
          <p class="jp-ro">${esc(it.ro === 'wo' ? 'o（wo）' : it.ro)}</p>
          ${sayBtn(it.ch, '🔊 再聽一次')}
          <dl class="jp-facts">
            ${it.src ? `<dt>字源</dt><dd>由漢字「${esc(it.src)}」演變而來</dd>` : ''}
            ${pair && it.s === 'k' ? `<dt>平假名</dt><dd lang="ja">${esc(pair.ch)}（同音）</dd>` : ''}
            ${it.tip ? `<dt>提示</dt><dd>${esc(it.tip)}</dd>` : ''}
          </dl>`;
      } else if (it.t === 'pair') {
        const other = this.byId.get(`p:${it.vs}`);
        speak = it.ch;
        body = `
          <div class="jp-big jp-big-word" lang="ja">${esc(it.ch)}</div>
          <p class="jp-ro">${esc(it.ro)}　${esc(it.zh)}</p>
          ${sayBtn(it.ch, '🔊 再聽一次')}
          <dl class="jp-facts">
            <dt>比較</dt><dd><span lang="ja">${esc(other.ch)}</span>（${esc(other.ro)}，${esc(other.zh)}）${sayBtn(other.ch)}</dd>
            <dt>重點</dt><dd>兩個字只差在${/っ/.test(it.ch + other.ch) ? '有沒有停頓一拍（促音）' : /[ゃゅょ]/.test(it.ch + other.ch) ? '是一拍的拗音還是兩拍' : '母音有沒有拉長一拍（長音）'}，仔細聽聽看。</dd>
          </dl>`;
      } else {
        speak = it.kana;
        const long = [...it.kana].length > 6;
        body = `
          <div class="jp-big jp-big-word${long ? ' long' : ''}" lang="ja">${esc(it.kana)}</div>
          ${it.jp ? `<p class="jp-kanji" lang="ja">${esc(it.jp)}</p>` : ''}
          <p class="jp-ro">${p.romaji ? esc(it.ro) : ''}</p>
          <p class="jp-zh">${esc(it.zh)}</p>
          ${sayBtn(it.kana, '🔊 再聽一次')}
          ${it.note ? `<dl class="jp-facts"><dt>備註</dt><dd>${esc(it.note)}</dd></dl>` : ''}`;
      }
      box.innerHTML = `
        <section class="card jp-flow jp-intro">
          <p class="jp-tag">新${it.t === 'kana' ? '假名' : it.t === 'pair' ? '聽辨' : '單字'}・${esc(u.name)}</p>
          ${body}
          <button class="btn btn-big" id="jp-next">記住了</button>
          <p class="muted small key-hint">跟著唸出來，記得更牢</p>
        </section>`;
      Speech.say(speak);
      const go = () => {
        if (!this.progress.has(it.id)) {
          this.save({ id: it.id, box: 0, nextReview: today(), correct: 0, wrong: 0, lastAt: new Date().toISOString(), addedAt: today() });
        }
        this.advance(root);
      };
      box.querySelector('#jp-next').onclick = go;
      this.keyHandler = e => {
        if (e.key === 'Enter') { e.preventDefault(); go(); }
        if (e.key === ' ') { e.preventDefault(); Speech.say(speak); }
      };
    },

    // 依熟練度決定題型
    makeQuiz(it) {
      const r = this.progress.get(it.id);
      const b = Number(r?.box) || 0;
      const audio = Speech.ok();
      const pick = arr => arr[Math.floor(Math.random() * arr.length)];
      if (it.t === 'kana') {
        let kind = b <= 1 ? 'k2r' : b === 2 ? pick(audio ? ['r2k', 'listen', 'k2r'] : ['r2k', 'k2r']) : pick(audio ? ['type', 'listen', 'r2k'] : ['type', 'r2k']);
        const opts = this.kanaDistractors(it);
        if (kind === 'k2r') return { kind, prompt: `<div class="jp-big" lang="ja">${esc(it.ch)}</div>`, ask: '這個假名怎麼唸？', options: shuffle([it, ...opts]).map(o => ({ v: o.id, html: esc(o.ro) })), answer: it.id, say: it.ch };
        if (kind === 'type') return { kind, prompt: `<div class="jp-big" lang="ja">${esc(it.ch)}</div>`, ask: '輸入這個假名的羅馬拼音', answer: it.ro, say: it.ch };
        const options = shuffle([it, ...opts]).map(o => ({ v: o.id, html: ja(o.ch, 'jp-opt-kana') }));
        if (kind === 'listen') return { kind, prompt: `<button class="jp-listen" type="button" data-say="${esc(it.ch)}">🔊</button>`, ask: '聽聲音，選出正確的假名', options, answer: it.id, say: it.ch, autoSay: true };
        return { kind: 'r2k', prompt: `<div class="jp-big jp-big-ro">${esc(it.ro)}</div>`, ask: `哪一個是「${esc(it.ro)}」？（${it.s === 'h' ? '平假名' : '片假名'}）`, options, answer: it.id, say: it.ch };
      }
      if (it.t === 'pair') {
        const other = this.byId.get(`p:${it.vs}`);
        const options = shuffle([it, other]).map(o => ({ v: o.id, html: `${ja(o.ch, 'jp-opt-kana')}<small>${esc(o.zh)}</small>` }));
        if (!audio) return { kind: 'r2k', prompt: `<div class="jp-big jp-big-ro">${esc(it.ro)}</div>`, ask: '哪一個是這個讀音？', options, answer: it.id, say: it.ch };
        return { kind: 'listen', prompt: `<button class="jp-listen" type="button" data-say="${esc(it.ch)}">🔊</button>`, ask: '聽聲音，選出聽到的是哪一個', options, answer: it.id, say: it.ch, autoSay: true };
      }
      if (it.t === 'gram') {
        const sentence = it.q.includes('＿＿') ? it.q.replace('＿＿', it.ans) : it.ans;
        const qHtml = esc(it.q).replace('＿＿', '<span class="tg-blank">＿＿</span>');
        return { kind: 'gram', prompt: `<p class="jp-gq" lang="ja">${qHtml}</p>${it.zh ? `<p class="muted">${esc(it.zh)}</p>` : ''}`,
          ask: it.q.includes('＿＿') ? '選出空格裡正確的答案' : '選出正確的句子',
          options: shuffle(it.opts).map(o => ({ v: o, html: ja(o) })), answer: it.ans, say: sentence, sentence };
      }
      // 單字
      const p = this.prefs();
      const kind = b <= 1 ? 'j2z' : pick(audio ? ['z2j', 'listen', 'j2z'] : ['z2j', 'j2z']);
      const opts = this.wordDistractors(it);
      const ro = p.romaji && b <= 1 ? `<p class="jp-ro">${esc(it.ro)}</p>` : '';
      if (kind === 'z2j') return { kind, prompt: `<div class="jp-big jp-big-zh">${esc(it.zh)}</div>`, ask: '日文怎麼說？', options: shuffle([it, ...opts]).map(o => ({ v: o.id, html: ja(o.kana) })), answer: it.id, say: it.kana };
      const options = shuffle([it, ...opts]).map(o => ({ v: o.id, html: esc(o.zh) }));
      if (kind === 'listen') return { kind, prompt: `<button class="jp-listen" type="button" data-say="${esc(it.kana)}">🔊</button>`, ask: '聽聲音，選出意思', options, answer: it.id, say: it.kana, autoSay: true };
      return { kind: 'j2z', prompt: `<div class="jp-big jp-big-word${[...it.kana].length > 6 ? ' long' : ''}" lang="ja">${esc(it.kana)}</div>${it.jp ? `<p class="jp-kanji" lang="ja">${esc(it.jp)}</p>` : ''}${ro}`, ask: '這是什麼意思？', options, answer: it.id, say: it.kana };
    },

    kanaDistractors(it) {
      const sameScript = this.data.items.filter(x => x.t === 'kana' && x.s === it.s && x.id !== it.id && canon(x.ro) !== canon(it.ro));
      const group = CONFUSE.find(g => g.includes(it.ch));
      const confusable = shuffle(sameScript.filter(x => group && group.includes(x.ch))).slice(0, 2);
      const sameUnit = shuffle(sameScript.filter(x => x.unit === it.unit && !confusable.includes(x)));
      const learned = shuffle(sameScript.filter(x => this.progress.has(x.id) && !confusable.includes(x) && !sameUnit.includes(x)));
      const out = [];
      for (const x of [...confusable, ...sameUnit, ...learned, ...shuffle(sameScript)]) {
        if (out.length >= 3) break;
        if (!out.includes(x) && !out.some(o => canon(o.ro) === canon(x.ro))) out.push(x);
      }
      return out;
    },

    wordDistractors(it) {
      const words = this.data.items.filter(x => x.t === 'word' && x.id !== it.id && x.zh !== it.zh && x.kana !== it.kana);
      const same = shuffle(words.filter(x => x.unit === it.unit));
      const out = [];
      for (const x of [...same, ...shuffle(words)]) {
        if (out.length >= 3) break;
        if (!out.includes(x) && !out.some(o => o.zh === x.zh)) out.push(x);
      }
      return out;
    },

    grade(step, ok) {
      const s = this.session;
      s.total++;
      if (ok) s.right++;
      if (step.practice || step.retry) return;
      const t = today();
      const row = { ...(this.progress.get(step.id) || { id: step.id, box: 0, correct: 0, wrong: 0, addedAt: t }) };
      if (ok) {
        row.box = Math.min(INTERVALS.length - 1, (Number(row.box) || 0) + 1);
        row.nextReview = addDays(t, INTERVALS[row.box]);
        row.correct = (Number(row.correct) || 0) + 1;
      } else {
        row.box = 0;
        row.nextReview = addDays(t, 1);
        row.wrong = (Number(row.wrong) || 0) + 1;
      }
      row.lastAt = new Date().toISOString();
      this.save(row);
    },

    renderQuiz(box, root, step) {
      const s = this.session;
      const it = this.byId.get(step.id);
      if (!s.answered) s.quiz = this.makeQuiz(it);
      const q = s.quiz;
      const a = s.answered;
      const r = this.progress.get(it.id);
      const levelDots = `<span class="tg-dots" aria-label="熟練度 ${Math.min(Number(r?.box) || 0, MASTER_BOX)} / ${MASTER_BOX}">${Array.from({ length: MASTER_BOX }, (_, i) => `<i class="${i < (Number(r?.box) || 0) ? 'on' : ''}"></i>`).join('')}</span>`;

      let answerHtml = '';
      if (a) {
        if (it.t === 'kana') {
          answerHtml = `<p><span lang="ja" class="jp-ans-big">${esc(it.ch)}</span> <strong>${esc(it.ro)}</strong>${it.src ? `<span class="muted small">　字源 ${esc(it.src)}</span>` : ''}</p>${it.tip ? `<p class="small muted">${esc(it.tip)}</p>` : ''}`;
        } else if (it.t === 'pair') {
          answerHtml = `<p><span lang="ja" class="jp-ans-big">${esc(it.ch)}</span> ${esc(it.ro)}　${esc(it.zh)} ${sayBtn(it.ch)}</p>`;
        } else if (it.t === 'gram') {
          answerHtml = `<p lang="ja" class="jp-ans-sentence">${esc(q.sentence)} ${sayBtn(q.sentence)}</p>${it.zh ? `<p class="small">${esc(it.zh)}</p>` : ''}`;
        } else {
          answerHtml = `<p><span lang="ja" class="jp-ans-big">${esc(it.kana)}</span>${it.jp ? ` <span lang="ja" class="muted">${esc(it.jp)}</span>` : ''} <span class="muted small">${esc(it.ro)}</span> ${sayBtn(it.kana)}</p><p>${esc(it.zh)}${it.note ? `<span class="muted small">　${esc(it.note)}</span>` : ''}</p>`;
        }
      }

      const optionsHtml = q.options ? `
        <div class="quiz-options jp-options ${q.options.length === 2 ? 'two' : ''}">
          ${q.options.map((o, i) => {
            const cls = !a ? '' : o.v === q.answer ? 'right' : o.v === a.choice ? 'wrong' : 'dim';
            return `<button class="quiz-opt ${cls}" data-opt="${esc(o.v)}" ${a ? 'disabled' : ''}><span class="jp-key">${i + 1}</span>${o.html}</button>`;
          }).join('')}
        </div>` : `
        <form id="jp-type" class="spell-row">
          <input name="ro" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="例如 ka" ${a ? 'disabled' : ''} value="${a ? esc(a.choice) : ''}">
          <button class="btn" type="submit" ${a ? 'disabled' : ''}>確認</button>
        </form>`;

      box.innerHTML = `
        <section class="card jp-flow jp-quiz">
          <div class="jp-quiz-top">
            <span class="jp-tag">${step.retry ? '再試一次' : step.practice ? '練習' : step.fresh ? '新學' : '複習'}</span>
            ${step.practice || step.retry ? '' : levelDots}
          </div>
          <div class="jp-prompt">${q.prompt}</div>
          <p class="jp-ask">${q.ask}</p>
          ${optionsHtml}
          ${!a ? '<button class="link-btn small" id="jp-skip">不會，看答案</button>' : ''}
          ${a ? `
            <div class="tg-result ${a.ok ? 'ok' : 'no'}">
              <p class="tg-verdict">${a.ok ? '答對了！' : a.choice && !q.options ? `你輸入「${esc(a.choice)}」，正確答案是：` : '正確答案是：'}</p>
              ${answerHtml}
            </div>
            <button class="btn btn-big" id="jp-next">下一題</button>` : ''}
          <p class="muted small key-hint jp-keys">電腦可用數字鍵 1–4 作答、Enter 下一題、空白鍵重聽</p>
        </section>`;

      const answer = (ok, choice) => {
        if (s.answered) return;
        this.grade(step, ok);
        s.answered = { ok, choice };
        // 答錯：過 3 題後再出一次（不影響複習排程）
        if (!ok && !s.retried.has(it.id)) {
          s.retried.add(it.id);
          s.steps.splice(Math.min(s.i + 4, s.steps.length), 0, { k: 'quiz', id: it.id, retry: true });
        }
        Speech.say(q.say);
        this.renderQuiz(box, root, step);
        if (ok && (it.t === 'kana' || it.t === 'pair')) {
          const at = s.i;
          setTimeout(() => { if (this.session === s && s.i === at && s.answered && location.hash.startsWith('#/japanese/study')) this.advance(root); }, 1100);
        }
      };

      box.querySelectorAll('[data-opt]').forEach(b => b.onclick = () => answer(b.dataset.opt === q.answer, b.dataset.opt));
      const skip = box.querySelector('#jp-skip');
      if (skip) skip.onclick = () => answer(false, '');
      const form = box.querySelector('#jp-type');
      if (form && !a) {
        form.ro.focus();
        form.onsubmit = e => {
          e.preventDefault();
          const v = form.ro.value.trim();
          if (!v) return form.ro.focus();
          answer(canon(v) === canon(q.answer), v);
        };
      }
      const next = box.querySelector('#jp-next');
      if (next) { next.onclick = () => this.advance(root); if (!a.ok || !(it.t === 'kana' || it.t === 'pair')) next.focus({ preventScroll: true }); }
      if (!a && q.autoSay) Speech.say(q.say);

      this.keyHandler = e => {
        if (e.key === ' ' && !e.target.matches('input')) { e.preventDefault(); Speech.say(q.say); return; }
        if (s.answered) { if (e.key === 'Enter') { e.preventDefault(); this.advance(root); } return; }
        const n = Number(e.key);
        if (q.options && n >= 1 && n <= q.options.length) { e.preventDefault(); const o = q.options[n - 1]; answer(o.v === q.answer, o.v); }
      };
    },

    renderDone(box, root) {
      const s = this.session;
      if (!s.finishedAt) { s.finishedAt = Date.now(); this.flush(); }
      const t = this.totals();
      const cur = this.currentUnit();
      const pct = s.total ? Math.round((s.right / s.total) * 100) : 0;
      const tomorrow = [...this.progress.values()].filter(r => this.byId.has(r.id) && r.nextReview && r.nextReview <= addDays(today(), 1)).length;
      const nothing = !s.steps.length;
      const moreUnit = s.unitId && this.unitById.get(s.unitId).items.some(id => !this.progress.has(id)) ? s.unitId : (cur && cur.id);
      box.innerHTML = `
        <section class="card jp-flow jp-donecard">
          ${nothing ? `
            <h2>今天的進度完成了 🎉</h2>
            <p class="muted">沒有到期的複習，今天新學的數量也已經達成（每天 ${this.prefs().daily} 個）。</p>` : `
            <h2>${s.practice ? '練習完成' : '完成了'} 🎉</h2>
            <p class="jp-done-nums">
              <span><strong>${pct}%</strong> 答對率</span>
              ${s.practice ? '' : `<span><strong>${s.newCount}</strong> 個新學</span><span><strong>${s.reviewCount}</strong> 個複習</span>`}
            </p>
            <p class="muted small">明天要複習 ${tomorrow} 個。每天回來一下，記憶會越來越穩固。</p>`}
          <div class="jp-done-actions">
            ${moreUnit ? `<a class="btn btn-ghost" href="#/japanese/study/${moreUnit}" id="jp-more">再多學 5 個新的</a>` : ''}
            <a class="btn" href="#/japanese">回學習首頁</a>
          </div>
          <p class="muted small">累計熟記 ${t.done}・學習中 ${t.learning}・共 ${t.total}</p>
        </section>`;
      const more = box.querySelector('#jp-more');
      if (more) more.onclick = e => {
        e.preventDefault();
        // 額外多學：從目前單元拿 5 個新的
        const uid = moreUnit;
        const fresh = this.unitById.get(uid).items.filter(id => !this.progress.has(id)).slice(0, BATCH);
        const steps = [];
        fresh.forEach(id => {
          const it = this.byId.get(id);
          if (!this.progress.has(`L:${it.unit}`) && !steps.some(x => x.k === 'lesson') && this.unitById.get(it.unit).lesson) steps.push({ k: 'lesson', unit: it.unit });
          if (it.t !== 'gram') steps.push({ k: 'intro', id });
        });
        shuffle(fresh).forEach(id => steps.push({ k: 'quiz', id, fresh: true }));
        this.session = this.newSession(uid, steps, { newCount: fresh.length });
        if (location.hash !== `#/japanese/study/${uid}`) location.hash = `#/japanese/study/${uid}`;
        else this.renderStudy(root, uid);
      };
    }
  });
})();
