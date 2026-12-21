/* これどうやるの — 家の家電の使い方ボード
 * 画面：#/（ホーム） → #/a/<家電id>（家電ページ） → #/a/<家電id>/<やりたいことid>/<コマ>（コマ送り）
 * 家電を増やすときは data/<id>.json を作って、data/list.json に id を足すだけ。
 */
(() => {
  'use strict';

  const app = document.getElementById('app');
  const DATA = { list: null, items: {} };
  const SHOW_POS = new URLSearchParams(location.search).has('pos'); // 位置あわせモード

  // ---------- 小さな道具 ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const badge = (n, cls = '') => `<span class="num ${cls}" aria-label="${n}番のボタン">${n}</span>`;
  // 文章の中の ①〜⑳ を、絵の番号と同じ見た目の丸に置きかえる
  const rich = (s) => esc(s).replace(/[①-⑳]/g, (c) => badge(CIRCLED.indexOf(c) + 1, 'inline'));

  async function getJSON(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(url + ' を読めませんでした（' + res.status + '）');
    return res.json();
  }

  async function load() {
    DATA.list = await getJSON('data/list.json');
    const ids = DATA.list.appliances;
    const results = await Promise.allSettled(ids.map((id) => getJSON(`data/${id}.json`)));
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') DATA.items[ids[i]] = r.value;
      else console.warn(r.reason);
    });
  }

  function go(hash, replace = false) {
    if (replace) location.replace(hash);
    else location.hash = hash;
  }

  function header(title, backHash, icon = '') {
    return `<header class="bar">
      ${backHash ? `<a class="back" href="${backHash}" aria-label="もどる">◀ もどる</a>` : ''}
      <h1>${icon ? `<span class="hicon">${esc(icon)}</span>` : ''}${esc(title)}</h1>
    </header>`;
  }

  // ---------- 絵（本体＋番号） ----------
  // opts: { zoom: 'panel', marks: [1], parts: ['power'], all: true }
  function bodyPicture(a, opts = {}) {
    const [W, H] = a.pictureSize || [300, 400];
    const z = (opts.zoom && a.zooms && a.zooms[opts.zoom]) || [0, 0, 100, 100];
    const [zx, zy, zw, zh] = z;
    const ratio = (zw * W) / (zh * H);
    const focusMarks = opts.marks || [];
    const focusParts = opts.parts || [];
    const inView = (p) => p.x >= zx && p.x <= zx + zw && p.y >= zy && p.y <= zy + zh;

    // 全体の絵では、番号どうしが重ならないよう lx / ly の位置に出して線でつなぐ
    const callout = !opts.zoom;
    let lines = '';
    // 全体の絵で部品だけを指すときは、番号は出さない（左の番号とノズルなどが重なるため）
    const hideMarks = callout && focusParts.length && !focusMarks.length;
    const marks = (hideMarks ? [] : a.marks || [])
      .filter(inView)
      .map((m) => {
        const on = focusMarks.includes(m.n);
        const dim = focusMarks.length && !on;
        let x = m.x, y = m.y;
        if (callout && m.lx != null) {
          x = m.lx; y = m.ly;
          lines += `<line x1="${m.lx}" y1="${m.ly}" x2="${m.x}" y2="${m.y}"/><circle cx="${m.x}" cy="${m.y}" r="1"/>`;
        }
        return `<span class="pin ${on ? 'on' : ''} ${dim ? 'dim' : ''}" style="left:${x}%;top:${y}%">${badge(m.n)}</span>`;
      })
      .join('');

    const parts = (a.parts || [])
      .filter((p) => focusParts.includes(p.id) && inView(p))
      .map((p) => `<span class="part" style="left:${p.x}%;top:${p.y}%"><i class="ring"></i><b>${esc(p.name)}</b></span>`)
      .join('');

    // ランプ：絵ではふだん消えている。lit: { temp: 'blink' | 'on' } のときだけ黄色く光らせる
    const lit = opts.lit || {};
    const lamps = (a.lamps || [])
      .filter((l) => lit[l.id] && inView(l))
      .map((l) => `<span class="lamp ${lit[l.id] === 'blink' ? 'blink' : 'on'} ${esc(l.kind || '')}" style="left:${l.x}%;top:${l.y}%"></span>`)
      .join('');

    const stageStyle = `width:${(100 / zw) * 100}%;height:${(100 / zh) * 100}%;left:${(-zx / zw) * 100}%;top:${(-zy / zh) * 100}%`;
    return `<div class="picwrap"><div class="pic ${opts.zoom ? 'zoomed' : 'whole'}" style="aspect-ratio:${ratio};--r:${ratio}">
      <div class="stage" style="${stageStyle}">
        <img src="${esc(a.picture)}" alt="${esc(a.name)}の絵" draggable="false">
        ${lines ? `<svg class="lines" viewBox="0 0 100 100" preserveAspectRatio="none">${lines}</svg>` : ''}
        ${lamps}${marks}${parts}
      </div></div></div>`;
  }

  // カップの絵（からっぽ／お湯／できあがり）
  const CUP = {
    empty: { fill: 'none', level: 0 },
    water: { fill: '#bfe3ff', level: 0.55 },
    milk: { fill: '#f3ecdc', level: 0.55 },
    done: { fill: '#6b3e1f', level: 0.8, made: true },
    latte: { fill: '#c49a6c', level: 0.85, made: true },
  };
  function cupsPicture(cups, now, span = 1) {
    const n = cups.length;
    const w = 100;
    const parts = cups.map((st, i) => {
      const x = i * w;
      const c = CUP[st] || CUP.empty;
      const fill = c.fill;
      const level = c.level;
      const top = 30, bottom = 95, h = (bottom - top) * level;
      const steam = c.made
        ? `<path d="M${x + 38} 22q-6-8 0-14t0-14M${x + 52} 22q-6-8 0-14t0-14" fill="none" stroke="#b9b9b9" stroke-width="3" stroke-linecap="round"/>`
        : '';
      const ring = now != null && i >= now && i < now + span ? `<rect x="${x + 6}" y="4" width="${w - 12}" height="102" rx="14" fill="#fff3b0" stroke="#f0a500" stroke-width="3"/>` : '';
      const check = c.made ? `<circle cx="${x + 78}" cy="88" r="12" fill="#2e9d4f"/><path d="M${x + 72} 88l4 5 8-9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>` : '';
      return `${ring}${steam}
        <path d="M${x + 22} ${top}h56l-5 ${bottom - top}a6 6 0 0 1-6 5h-34a6 6 0 0 1-6-5z" fill="#fff" stroke="#555" stroke-width="3"/>
        ${level ? `<clipPath id="c${i}"><path d="M${x + 22} ${top}h56l-5 ${bottom - top}a6 6 0 0 1-6 5h-34a6 6 0 0 1-6-5z"/></clipPath>
        <rect x="${x + 20}" y="${bottom - h + 5}" width="60" height="${h}" fill="${fill}" clip-path="url(#c${i})"/>` : ''}
        <path d="M${x + 77} ${top + 12}q16 0 14 18t-17 18" fill="none" stroke="#555" stroke-width="3"/>
        ${check}`;
    }).join('');
    return `<div class="picwrap"><div class="pic cups" style="aspect-ratio:${(n * w) / 110};--r:${(n * w) / 110}">
      <svg viewBox="0 0 ${n * w} 110" role="img" aria-label="カップ${n}つ">${parts}</svg></div></div>`;
  }

  function framePicture(a, pic = {}) {
    if (pic.cups) return cupsPicture(pic.cups, pic.now, pic.span);
    if (pic.emoji) return `<div class="picwrap"><div class="emoji">${esc(pic.emoji)}</div></div>`;
    if (pic.image) return `<div class="picwrap"><img class="photo" src="${esc(pic.image)}" alt=""></div>`;
    return bodyPicture(a, pic);
  }

  // ---------- ① ホーム ----------
  function renderHome() {
    sessionStorage.removeItem('ret');
    const ids = DATA.list.appliances;
    const buttons = ids.map((id) => {
      const a = DATA.items[id];
      if (!a) return '';
      return `<a class="tile ${a.ready ? '' : 'notyet'}" href="#/a/${esc(id)}" style="--c:${esc(a.color || '#888')}">
        <span class="ticon">${esc(a.icon)}</span>
        <span class="tname">${esc(a.name)}</span>
        ${a.ready ? '' : '<span class="tsub">じゅんび中</span>'}
      </a>`;
    }).join('');
    app.innerHTML = `<section class="screen home">
      ${header(DATA.list.title || 'これどうやるの')}
      <p class="lead">使いたいものを おしてください</p>
      <nav class="tiles">${buttons}</nav>
    </section>`;
  }

  // ---------- ② 家電ページ ----------
  function renderAppliance(a) {
    sessionStorage.removeItem('ret');
    if (!a.ready) {
      app.innerHTML = `<section class="screen">
        ${header(a.name, '#/', a.icon)}
        <div class="empty"><p class="big">${esc(a.icon)}</p><p>${esc(a.name)}は<br>まだ じゅんび中です。</p></div>
      </section>`;
      return;
    }
    const legend = (a.marks || []).map((m) => `<li>${badge(m.n)}<span><b>${esc(m.name)}</b>${m.note ? `<small>${esc(m.note)}</small>` : ''}</span></li>`).join('');
    const settings = (a.settings || []).map((s) => `<li>${rich(s)}</li>`).join('');
    // やりたいことを groups（のむ／おていれ など）ごとに並べる。groups が無ければ1つにまとめる
    const groups = a.groups && a.groups.length ? a.groups : [{ id: null, title: 'やりたいこと' }];
    const taskLink = (t, compact) => compact
      ? `<a class="task mini" href="#/a/${esc(a.id)}/${esc(t.id)}/0"><span class="tkicon">${esc(t.icon || '▶')}</span><span>${esc(t.short || t.title)}</span></a>`
      : `<a class="task" href="#/a/${esc(a.id)}/${esc(t.id)}/0"><span class="tkicon">${esc(t.icon || '▶')}</span><span>${esc(t.title)}</span></a>`;
    const drinks = (a.drinks || []).length
      ? `<h2>${esc((a.make && a.make.title) || 'のむ')}</h2><nav class="drinks">${a.drinks.map((d) => `<a class="drink" href="#/a/${esc(a.id)}/make/${esc(d.id)}"><span class="tkicon">${esc(d.icon || '☕')}</span><span class="dtext"><b>${esc(d.name)}</b>${d.desc ? `<small>${rich(d.desc)}</small>` : ''}</span></a>`).join('')}</nav>`
      : '';
    const tasks = groups.map((g) => {
      const list = (a.tasks || []).filter((t) => (g.id === null ? true : t.group === g.id));
      if (!list.length) return '';
      return `<h2>${esc(g.title)}</h2><nav class="tasks ${g.compact ? 'compact' : ''}">${list.map((t) => taskLink(t, g.compact)).join('')}</nav>`;
    }).join('');

    app.innerHTML = `<section class="screen appliance" style="--c:${esc(a.color || '#888')}">
      ${header(a.name, '#/', a.icon)}
      <p class="model">うちのは <b>${esc(a.maker || '')} ${esc(a.model || '')}</b></p>
      <div class="apptop">
        ${bodyPicture(a, {})}
        <div class="side">
          <ul class="legend">${legend}</ul>
        </div>
      </div>
      ${settings ? `<ul class="settings">${settings}</ul>` : ''}
      ${drinks}
      ${tasks}
    </section>`;

    // 「うちは …」の行を長押しすると管理者メニュー
    const model = app.querySelector('.model');
    if (model && a.admin) {
      let timer = null;
      const stop = () => clearTimeout(timer);
      model.addEventListener('pointerdown', () => { stop(); timer = setTimeout(() => go(`#/a/${a.id}/admin`), 900); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => model.addEventListener(ev, stop));
      model.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    if (SHOW_POS) enablePosHelper();
  }

  // 位置あわせモード：URLに ?pos をつけて開き、絵をタップすると x / y（%）が出る
  function enablePosHelper() {
    const stage = app.querySelector('.stage');
    if (!stage) return;
    const out = document.createElement('div');
    out.className = 'posout';
    out.textContent = '絵をタップすると位置が出ます';
    app.appendChild(out);
    stage.addEventListener('click', (e) => {
      const r = stage.getBoundingClientRect();
      const x = (((e.clientX - r.left) / r.width) * 100).toFixed(1);
      const y = (((e.clientY - r.top) / r.height) * 100).toFixed(1);
      out.textContent = `"x": ${x}, "y": ${y}`;
    });
  }

  // ---------- 管理者メニュー（家電ページの「うちは …」を長押しで開く。親には見せない細かい手順） ----------
  function renderAdmin(a, topicId) {
    const ad = a.admin;
    if (!ad) return renderAppliance(a);
    const color = `--c:${esc(a.color || '#888')}`;
    const topic = topicId && (ad.topics || []).find((x) => x.id === topicId);
    if (!topic) {
      const groups = ad.groups && ad.groups.length ? ad.groups : [{ id: null, title: '' }];
      const list = groups.map((g) => {
        const ts = (ad.topics || []).filter((t) => (g.id === null ? true : t.group === g.id));
        if (!ts.length) return '';
        return `${g.title ? `<h2>${esc(g.title)}</h2>` : ''}<nav class="admlist">${ts.map((t) => `<a class="adm" href="#/a/${esc(a.id)}/admin/${esc(t.id)}"><span class="tkicon">${esc(t.icon || '▶')}</span><span><b>${rich(t.title)}</b>${t.sub ? `<small>${rich(t.sub)}</small>` : ''}</span></a>`).join('')}</nav>`;
      }).join('');
      app.innerHTML = `<section class="screen doc" style="${color}">
        ${header(ad.title || '管理者メニュー', `#/a/${a.id}`, '🔧')}
        ${ad.lead ? `<p class="doclead">${rich(ad.lead)}</p>` : ''}
        ${list}
      </section>`;
      return;
    }
    const meta = [['いつ', topic.when], ['時間', topic.time], ['用意', topic.need]]
      .filter(([, v]) => v).map(([k, v]) => `<li><b>${k}</b><span>${rich(v)}</span></li>`).join('');
    const blocks = (topic.blocks || []).map((b) => `<section class="blk">
        ${b.h ? `<h3>${rich(b.h)}</h3>` : ''}
        ${b.pic ? `<div class="docpic">${framePicture(a, b.pic)}</div>` : ''}
        ${b.p ? `<p>${rich(b.p)}</p>` : ''}
        ${b.steps ? `<ol class="steps">${b.steps.map((x) => `<li>${rich(x)}</li>`).join('')}</ol>` : ''}
        ${b.list ? `<ul class="dl">${b.list.map((x) => `<li>${rich(x)}</li>`).join('')}</ul>` : ''}
        ${b.warn ? `<div class="tip"><b>注意</b><span>${rich(b.warn)}</span></div>` : ''}
      </section>`).join('');
    app.innerHTML = `<section class="screen doc" style="${color}">
      ${header(topic.title, `#/a/${a.id}/admin`, topic.icon)}
      ${meta ? `<ul class="meta">${meta}</ul>` : ''}
      ${blocks}
      ${topic.source ? `<p class="src">${rich(topic.source)}</p>` : ''}
      <a class="backadm" href="#/a/${esc(a.id)}/admin">◀ 管理者メニューにもどる</a>
    </section>`;
  }

  // ---------- のむ：「何を」「何杯」から手順を組み立てる ----------
  function drinkOf(a, id) {
    const d = (a.drinks || []).find((x) => x.id === id);
    if (!d) return null;
    const base = d.base && d.base !== id ? drinkOf(a, d.base) : null;
    return base ? { ...base, ...d, vars: { ...(base.vars || {}), ...(d.vars || {}) } } : d;
  }

  function renderCount(a, d) {
    const counts = (a.make && a.make.counts) || [1, 2, 3, 4];
    app.innerHTML = `<section class="screen count" style="--c:${esc(a.color || '#888')}">
      ${header(d.name, `#/a/${a.id}`, d.icon)}
      ${d.desc ? `<p class="ddesc">${rich(d.desc)}</p>` : ''}
      <p class="lead">何杯つくる？</p>
      <nav class="counts">${counts.map((c) => `<a class="cnt" href="#/a/${esc(a.id)}/make/${esc(d.id)}/${c}/0"><b>${c}杯</b><span>${esc(d.icon || '☕').repeat(c)}</span></a>`).join('')}</nav>
    </section>`;
  }

  // {n} などの差しこみ。文字列の中だけを置きかえる
  function fill(obj, vars) {
    const json = JSON.stringify(obj).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? JSON.stringify(String(vars[k])).slice(1, -1) : m));
    return JSON.parse(json);
  }

  function buildMake(a, d, n) {
    const m = a.make || {};
    const frames = [];
    const vars0 = { done: 'done', ...(d.vars || {}), n, name: d.name, each: n > 1 ? 'それぞれに、' : '' };
    const add = (list, ctx = {}) => (list || []).forEach((f) => {
      if (f.only === 'multi' && n < 2) return;
      if (f.only === 'single' && n !== 1) return;
      const g = fill(f, { ...vars0, ...(ctx.vars || {}) });
      delete g.only;
      if (g.pic && typeof g.pic.cups === 'string') {
        const st = g.pic.cups;
        g.pic = g.pic.all || ctx.k == null
          ? { cups: Array(n).fill(st) }
          : { cups: Array.from({ length: n }, (_, i) => (i < ctx.k ? vars0.done : i < ctx.k + ctx.size ? st : 'empty')), now: ctx.k, span: ctx.size };
      }
      frames.push(g);
    });
    add(m.start);
    add(d.prep);
    const units = [...(d.units || [])].sort((x, y) => y.size - x.size);
    const used = {};
    for (let k = 0; k < n && units.length;) {
      const u = units.find((x) => x.size <= n - k) || units[units.length - 1];
      const list = used[u.size] && u.again ? u.again : u.frames;
      used[u.size] = true;
      const cup = u.size > 1 ? `カップ${u.size}つ` : n === 1 ? 'カップ' : `${k + 1}つめのカップ`;
      add(list, { k, size: u.size, vars: { cup, prev: k > 0 ? 'できたカップをどかして、' : '' } });
      k += u.size;
    }
    add(d.finish);
    add(m.end);
    return { id: `make/${d.id}/${n}`, title: `${d.name}を${n}杯`, icon: d.icon, frames };
  }

  // ---------- ③ やりたいこと（コマ送り） ----------
  function renderTask(a, t, idx) {
    const frames = t.frames || [];
    const i = Math.max(0, Math.min(frames.length - 1, idx | 0));
    const f = frames[i] || { text: '' };
    const base = `#/a/${a.id}/${t.id}/`;
    // choices があるコマ＝「どれ？」とえらぶ目次。目次のある手順は、点（何コマめ）を出さない
    const hasMenu = frames.some((fr) => fr.end);
    const isEnd = i === frames.length - 1 || f.end;
    const prevIdx = f.back != null ? f.back : i > 0 ? i - 1 : null;
    const prevLabel = f.back != null ? '◀ えらぶ' : '◀ まえ';
    const dots = hasMenu || frames.length > 14 ? '' : frames.map((_, k) => `<i class="${k < i ? 'past' : k === i ? 'cur' : ''}"></i>`).join('');
    const bar = !hasMenu && frames.length > 14 ? `<div class="prog" aria-label="${frames.length}コマのうち ${i + 1}コマめ"><i style="width:${(((i + 1) / frames.length) * 100).toFixed(1)}%"></i></div>` : '';
    let ret = null;
    try { ret = JSON.parse(sessionStorage.getItem('ret') || 'null'); } catch (e) { ret = null; }
    if (ret && ret.hash.startsWith(base)) ret = null;
    const choices = f.choices
      ? `<nav class="choices ${f.choices.some((c) => c.note) ? 'list' : ''} ${f.choices.length <= 2 ? 'few' : ''}">${f.choices.map((c) => `<a class="choice" href="${base}${c.to}">${c.image ? `<img src="${esc(c.image)}" alt="">` : ''}<span class="ctext"><b>${rich(c.label)}</b>${c.note ? `<small>${rich(c.note)}</small>` : ''}${c.act ? `<em>${rich(c.act)}</em>` : ''}</span></a>`).join('')}</nav>`
      : '';
    // ほかの手順へ飛ぶボタン（link は1つ、links は横に並べる）
    const links = f.links || (f.link ? [f.link] : []);
    const jumps = links.length
      ? `<nav class="jumps ${links.length > 1 ? 'many' : ''}">${links.map((l) => `<a class="jump" href="#/a/${esc(a.id)}/${esc(l.task)}/0">▶ ${esc(l.label)}</a>`).join('')}</nav>`
      : '';
    const prevBtn = prevIdx != null ? `<a class="prev" href="${base}${prevIdx}">${prevLabel}</a>` : `<span class="prev off"></span>`;
    const endBtn = ret ? `<a class="next done back2" href="${esc(ret.hash)}">つづきにもどる</a>` : `<a class="next done" href="#/a/${a.id}">おわり</a>`;
    const pager = f.choices
      ? (prevIdx != null ? `<nav class="pager">${prevBtn}<span></span></nav>` : '')
      : `<nav class="pager">
        ${prevBtn}
        ${isEnd ? endBtn : `<a class="next" href="${base}${i + 1}">つぎ ▶</a>`}
      </nav>`;

    app.innerHTML = `<section class="screen frame" style="--c:${esc(a.color || '#888')}">
      ${header(t.title, `#/a/${a.id}`, a.icon)}
      ${dots ? `<div class="dots" aria-label="${frames.length}コマのうち ${i + 1}コマめ">${dots}</div>` : bar}
      ${f.choices && !f.pic ? '' : framePicture(a, f.pic)}
      <p class="say">${rich(f.text)}</p>
      ${f.tip ? `<div class="tip"><b>ここで迷う</b><span>${rich(f.tip)}</span></div>` : ''}
      ${jumps}
      ${choices}
      ${pager}
    </section>`;

    // コマ送りは履歴に積まない（もどるボタンで家電ページへ一発でもどれるように）
    app.querySelectorAll('.pager a, .choice').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        if (el.classList.contains('back2')) sessionStorage.removeItem('ret');
        go(el.getAttribute('href'), true);
      });
    });
    // ほかの手順へ飛ぶときは、もどり先をおぼえておく（飛んだ先の最後に「つづきにもどる」）
    app.querySelectorAll('.jump').forEach((el) => {
      el.addEventListener('click', () => sessionStorage.setItem('ret', JSON.stringify({ hash: location.hash })));
    });
    // 左右にスワイプでもめくれる
    let sx = null, sy = null;
    const sec = app.querySelector('.frame');
    sec.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    sec.addEventListener('touchend', (e) => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (dx < 0 && !isEnd && !f.choices) go(base + (i + 1), true);
      if (dx > 0 && prevIdx != null) go(base + prevIdx, true);
    });
  }

  // ---------- 画面の切りかえ ----------
  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    window.scrollTo(0, 0);
    if (parts[0] === 'a' && DATA.items[parts[1]]) {
      const a = DATA.items[parts[1]];
      if (parts[2] === 'admin') return renderAdmin(a, parts[3]);
      if (parts[2] === 'make') {
        const d = drinkOf(a, parts[3]);
        if (d && parts[4]) return renderTask(a, buildMake(a, d, Math.max(1, parseInt(parts[4], 10) || 1)), parseInt(parts[5] || '0', 10));
        if (d) return renderCount(a, d);
      }
      const t = parts[2] && (a.tasks || []).find((x) => x.id === parts[2]);
      if (t) return renderTask(a, t, parseInt(parts[3] || '0', 10));
      return renderAppliance(a);
    }
    renderHome();
  }

  window.addEventListener('hashchange', route);
  load()
    .then(route)
    .catch((err) => {
      app.innerHTML = `<section class="screen"><div class="empty"><p>読みこめませんでした。<br>電波のよいところで、もう一度ひらいてください。</p><p class="small">${esc(err.message)}</p></div></section>`;
    });
})();
