const state = {
  months: [],
  currentMonth: '',
  currentDate: '',
  dailyData: null,
  activeHotspot: 'all',
  searchQuery: '',
  searchAllMonths: false,
  searchIndexCache: new Map(), // month -> items[]
  activeRepo: null
};

const els = {
  monthSelect: document.getElementById('monthSelect'),
  dateSelect: document.getElementById('dateSelect'),
  hotspotTabs: document.getElementById('hotspotTabs'),
  metaStats: document.getElementById('metaStats'),
  repoGrid: document.getElementById('repoGrid'),
  searchInput: document.getElementById('searchInput'),
  searchAllMonths: document.getElementById('searchAllMonths'),
  searchBanner: document.getElementById('searchBanner'),
  favoritesBtn: document.getElementById('favoritesBtn'),
  favCountBadge: document.getElementById('favCountBadge'),
  favBackdrop: document.getElementById('favBackdrop'),
  favDrawer: document.getElementById('favDrawer'),
  closeFavDrawerBtn: document.getElementById('closeFavDrawerBtn'),
  favCategoryTabs: document.getElementById('favCategoryTabs'),
  favList: document.getElementById('favList'),
  themeToggle: document.getElementById('themeToggle'),
  aiConfigBtn: document.getElementById('aiConfigBtn'),
  drawerConfigBtn: document.getElementById('drawerConfigBtn'),
  drawerModeBadge: document.getElementById('drawerModeBadge'),
  aiModalBackdrop: document.getElementById('aiModalBackdrop'),
  closeAiModalBtn: document.getElementById('closeAiModalBtn'),
  aiConfigForm: document.getElementById('aiConfigForm'),
  aiBaseUrlInput: document.getElementById('aiBaseUrlInput'),
  aiModelInput: document.getElementById('aiModelInput'),
  aiApiKeyInput: document.getElementById('aiApiKeyInput'),
  syncGithubTokenInput: document.getElementById('syncGithubTokenInput'),
  syncNoteflowRepoInput: document.getElementById('syncNoteflowRepoInput'),
  syncKbRepoInput: document.getElementById('syncKbRepoInput'),
  clearAiConfigBtn: document.getElementById('clearAiConfigBtn'),
  aiDrawer: document.getElementById('aiDrawer'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  drawerRepoName: document.getElementById('drawerRepoName'),
  drawerGithubLink: document.getElementById('drawerGithubLink'),
  drawerDeepwikiLink: document.getElementById('drawerDeepwikiLink'),
  drawerGitingestLink: document.getElementById('drawerGitingestLink'),
  drawerMessages: document.getElementById('drawerMessages'),
  drawerForm: document.getElementById('drawerForm'),
  drawerInput: document.getElementById('drawerInput'),
  drawerSendBtn: document.getElementById('drawerSendBtn')
};

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&middot;/gi, '·')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function formatInlineMarkdown(escapedLine) {
  return escapedLine
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function renderMarkdown(md = '') {
  const normalized = decodeHtmlEntities(md).replace(/\r\n/g, '\n');
  const blocks = [];
  const withPlaceholders = normalized.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = blocks.length;
    blocks.push(`<pre><code>${escapeHtml(code.trimEnd())}</code></pre>`);
    return `\n@@CODE_BLOCK_${idx}@@\n`;
  });

  const lines = withPlaceholders.split('\n');
  const out = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }

    const codeToken = line.match(/^@@CODE_BLOCK_(\d+)@@$/);
    if (codeToken) {
      closeList();
      out.push(blocks[Number(codeToken[1])]);
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1].length;
      out.push(`<h${level}>${formatInlineMarkdown(escapeHtml(headingMatch[2]))}</h${level}>`);
      continue;
    }

    if (line.startsWith('> ')) {
      closeList();
      out.push(`<blockquote>${formatInlineMarkdown(escapeHtml(line.slice(2)))}</blockquote>`);
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${formatInlineMarkdown(escapeHtml(line.replace(/^[-*•]\s+/, '')))}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${formatInlineMarkdown(escapeHtml(line))}</p>`);
  }
  closeList();
  return out.join('');
}

const AI_PRESETS = {
  deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' }
};

function getSavedAiConfig() {
  try {
    return JSON.parse(localStorage.getItem('github_daily_ai_config') || '{}');
  } catch {
    return {};
  }
}

function updateModeBadge(mode) {
  const cfg = getSavedAiConfig();
  if (mode === 'custom-llm' || (!mode && cfg.apiKey)) {
    els.drawerModeBadge.textContent = `自定义模型 (${cfg.model || 'LLM'})`;
  } else if (mode === 'workers-ai') {
    els.drawerModeBadge.textContent = 'Workers AI';
  } else if (mode === 'llm') {
    els.drawerModeBadge.textContent = '服务端 LLM';
  } else if (mode === 'readme-analysis') {
    els.drawerModeBadge.textContent = 'README 实时解析';
  } else {
    els.drawerModeBadge.textContent = '内置 AI / 实时解析';
  }
}

function openAiModal() {
  const cfg = getSavedAiConfig();
  els.aiBaseUrlInput.value = cfg.baseUrl || '';
  els.aiModelInput.value = cfg.model || '';
  els.aiApiKeyInput.value = cfg.apiKey || '';
  els.syncGithubTokenInput.value = cfg.githubToken || '';
  els.syncNoteflowRepoInput.value = cfg.noteflowRepo || 'rowkin/noteflow-data';
  els.syncKbRepoInput.value = cfg.kbRepo || 'rowkin/knowledge-base';
  els.aiModalBackdrop.hidden = false;
}

function closeAiModal() {
  els.aiModalBackdrop.hidden = true;
}

const KB_CATEGORY_OPTIONS = [
  { id: 'ai-engineering', label: 'AI 与 Agent 工程化' },
  { id: 'frontend', label: '前端开发' },
  { id: 'devops', label: 'DevOps 与云原生' },
  { id: 'cli', label: 'CLI 与包管理' },
  { id: 'tools', label: '开发工具与效率' },
  { id: 'python', label: 'Python 与全栈' },
  { id: 'database', label: '数据库与存储' },
  { id: 'network', label: '网络 / CDN / 代理' },
  { id: 'git-collab', label: 'Git 协作与审查' }
];

const NOTEFLOW_CATEGORIES = ['GitHub热点', 'AI Agent', '前端开发', 'DevOps', '效率工具', '开源架构'];

let activeFavCategory = '全部';

function getFavoritesMap() {
  try {
    return JSON.parse(localStorage.getItem('github_daily_favorites') || '{}');
  } catch {
    return {};
  }
}

function saveFavoritesMap(map) {
  localStorage.setItem('github_daily_favorites', JSON.stringify(map));
  updateFavBadge();
}

function updateFavBadge() {
  const count = Object.keys(getFavoritesMap()).length;
  els.favCountBadge.textContent = String(count);
}

function inferDefaultCategories(repo) {
  const hotspots = repo.hotspots || [];
  if (hotspots.includes('ai-agent')) return { nf: 'AI Agent', kb: 'ai-engineering' };
  if (hotspots.includes('frontend')) return { nf: '前端开发', kb: 'frontend' };
  if (hotspots.includes('infra')) return { nf: 'DevOps', kb: 'devops' };
  if (hotspots.includes('dev-tools')) return { nf: '效率工具', kb: 'cli' };
  return { nf: 'GitHub热点', kb: 'tools' };
}

function buildDefaultNoteContent(repo) {
  const summary = repo.summary || {};
  const caps = (summary.capabilities || []).map((c) => `- ${c}`).join('\n');
  const quick = summary.quickStart ? `\n## 快速上手\n\`\`\`bash\n${summary.quickStart}\n\`\`\`\n` : '';
  return `> 项目地址：${repo.html_url} （⭐ ${formatNumber(repo.stars)} · ${repo.language || 'Unknown'}）\n\n## 核心定位\n${summary.oneLiner || repo.oneLiner || repo.description || ''}\n\n## 核心能力\n${caps || '- 待补充'}${quick}\n## 个人笔记 / 沉淀思考\n- `;
}

function upsertFavorite(repo, extraMarkdown = '') {
  const map = getFavoritesMap();
  const fullName = repo.full_name;
  const existing = map[fullName];
  const defaults = inferDefaultCategories(repo);
  const baseNote = existing?.note || buildDefaultNoteContent(repo);
  const mergedNote = extraMarkdown ? `${baseNote}\n\n## AI 助手分析沉淀\n${extraMarkdown}` : baseNote;

  map[fullName] = {
    full_name: fullName,
    html_url: repo.html_url || `https://github.com/${fullName}`,
    language: repo.language || '',
    stars: repo.stars || 0,
    topics: repo.topics || [],
    summary: repo.summary || { oneLiner: repo.oneLiner || repo.description || '' },
    category: existing?.category || defaults.nf,
    kbCategory: existing?.kbCategory || defaults.kb,
    note: mergedNote,
    savedAt: existing?.savedAt || new Date().toISOString()
  };
  saveFavoritesMap(map);
}

function toggleFavorite(repo) {
  const map = getFavoritesMap();
  if (map[repo.full_name]) {
    delete map[repo.full_name];
    saveFavoritesMap(map);
  } else {
    upsertFavorite(repo);
  }
  renderRepos();
}

function openFavDrawer() {
  renderFavDrawer();
  els.favBackdrop.hidden = false;
  els.favDrawer.classList.add('open');
  els.favDrawer.setAttribute('aria-hidden', 'false');
}

function closeFavDrawer() {
  els.favDrawer.classList.remove('open');
  els.favDrawer.setAttribute('aria-hidden', 'true');
  els.favBackdrop.hidden = true;
}

async function syncFavoriteItem(fullName, target, statusEl) {
  const map = getFavoritesMap();
  const item = map[fullName];
  if (!item) return;

  const cfg = getSavedAiConfig();
  statusEl.className = 'fav-status';
  statusEl.textContent = target === 'noteflow' ? '正在同步到 NoteFlow...' : '正在沉淀到知识库...';

  try {
    const res = await fetch('/api/sync-note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        target,
        id: `gh-${fullName.replace(/[^a-zA-Z0-9]/g, '-')}`,
        repoName: fullName.split('/')[1] || fullName,
        title: `${fullName}：${(item.summary?.oneLiner || '开源项目解析').slice(0, 36)}`,
        summary: item.summary?.oneLiner || '',
        category: target === 'noteflow' ? item.category : item.kbCategory,
        tags: [...new Set(['GitHub', item.language, ...(item.topics || []).slice(0, 3)].filter(Boolean))],
        content: item.note,
        sourceUrl: item.html_url,
        githubToken: cfg.githubToken || '',
        targetRepo: target === 'noteflow' ? (cfg.noteflowRepo || 'rowkin/noteflow-data') : (cfg.kbRepo || 'rowkin/knowledge-base')
      })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      statusEl.className = 'fav-status';
      statusEl.innerHTML = `✅ 已同步至 <a href="${escapeHtml(data.htmlUrl)}" target="_blank" rel="noopener">${escapeHtml(data.path)} ↗</a>`;
    } else {
      statusEl.className = 'fav-status is-error';
      statusEl.textContent = `❌ ${data.error || '同步失败'}`;
    }
  } catch (err) {
    statusEl.className = 'fav-status is-error';
    statusEl.textContent = `❌ 网络异常: ${err.message}`;
  }
}

function renderFavDrawer() {
  const map = getFavoritesMap();
  const allItems = Object.values(map).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
  const cats = ['全部', ...new Set(allItems.map((i) => i.category || 'GitHub热点'))];
  if (!cats.includes(activeFavCategory)) activeFavCategory = '全部';

  els.favCategoryTabs.innerHTML = cats
    .map((c) => `<button class="prompt-chip ${activeFavCategory === c ? 'active' : ''}" data-fav-cat="${escapeHtml(c)}">${escapeHtml(c)}</button>`)
    .join('');

  els.favCategoryTabs.querySelectorAll('[data-fav-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeFavCategory = btn.dataset.favCat;
      renderFavDrawer();
    });
  });

  const list = activeFavCategory === '全部' ? allItems : allItems.filter((i) => i.category === activeFavCategory);
  if (!list.length) {
    els.favList.innerHTML = '<div class="empty-state">暂无收藏项目，点击项目卡片上的「☆ 收藏」即可归类沉淀。</div>';
    return;
  }

  els.favList.innerHTML = list
    .map((item) => {
      const nfOpts = NOTEFLOW_CATEGORIES.map(
        (c) => `<option value="${escapeHtml(c)}" ${item.category === c ? 'selected' : ''}>NoteFlow: ${escapeHtml(c)}</option>`
      ).join('');
      const kbOpts = KB_CATEGORY_OPTIONS.map(
        (c) => `<option value="${escapeHtml(c.id)}" ${item.kbCategory === c.id ? 'selected' : ''}>知识库: ${escapeHtml(c.label)}</option>`
      ).join('');

      return `
        <div class="fav-item" data-fav-repo="${escapeHtml(item.full_name)}">
          <div class="fav-item-head">
            <a class="repo-name" href="${escapeHtml(item.html_url)}" target="_blank" rel="noopener">${escapeHtml(item.full_name)}</a>
            <button class="btn-link" data-remove-fav="${escapeHtml(item.full_name)}">移除</button>
          </div>
          <div class="fav-item-controls">
            <select class="select-ctrl" data-nf-cat="${escapeHtml(item.full_name)}">${nfOpts}</select>
            <select class="select-ctrl" data-kb-cat="${escapeHtml(item.full_name)}">${kbOpts}</select>
          </div>
          <textarea class="fav-note-input" data-fav-note="${escapeHtml(item.full_name)}">${escapeHtml(item.note)}</textarea>
          <div class="fav-sync-row">
            <button class="btn-ai" data-sync-target="noteflow" data-sync-repo="${escapeHtml(item.full_name)}">☁️ 一键添加到 NoteFlow</button>
            <button class="btn-link" data-sync-target="knowledge-base" data-sync-repo="${escapeHtml(item.full_name)}">📚 沉淀到知识库</button>
            <button class="btn-link" data-copy-md="${escapeHtml(item.full_name)}">📋 复制 MD</button>
          </div>
          <div class="fav-status" data-fav-status="${escapeHtml(item.full_name)}"></div>
        </div>
      `;
    })
    .join('');

  els.favList.querySelectorAll('[data-fav-note]').forEach((ta) => {
    ta.addEventListener('input', () => {
      const m = getFavoritesMap();
      if (m[ta.dataset.favNote]) {
        m[ta.dataset.favNote].note = ta.value;
        saveFavoritesMap(m);
      }
    });
  });

  els.favList.querySelectorAll('[data-nf-cat]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const m = getFavoritesMap();
      if (m[sel.dataset.nfCat]) {
        m[sel.dataset.nfCat].category = sel.value;
        saveFavoritesMap(m);
      }
    });
  });

  els.favList.querySelectorAll('[data-kb-cat]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const m = getFavoritesMap();
      if (m[sel.dataset.kbCat]) {
        m[sel.dataset.kbCat].kbCategory = sel.value;
        saveFavoritesMap(m);
      }
    });
  });

  els.favList.querySelectorAll('[data-remove-fav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = getFavoritesMap();
      delete m[btn.dataset.removeFav];
      saveFavoritesMap(m);
      renderFavDrawer();
      renderRepos();
    });
  });

  els.favList.querySelectorAll('[data-sync-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repoName = btn.dataset.syncRepo;
      const statusEl = els.favList.querySelector(`[data-fav-status="${CSS.escape(repoName)}"]`);
      syncFavoriteItem(repoName, btn.dataset.syncTarget, statusEl);
    });
  });

  els.favList.querySelectorAll('[data-copy-md]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const repoName = btn.dataset.copyMd;
      const item = getFavoritesMap()[repoName];
      const statusEl = els.favList.querySelector(`[data-fav-status="${CSS.escape(repoName)}"]`);
      if (!item) return;
      await navigator.clipboard.writeText(`# ${item.full_name}\n\n${item.note}`);
      statusEl.className = 'fav-status';
      statusEl.textContent = '✅ 已复制 Markdown，可直接粘贴到 NoteFlow 或知识库！';
    });
  });
}

function formatNumber(n = 0) {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function initTheme() {
  const saved = localStorage.getItem('github_daily_theme');
  const theme = saved === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', theme);
  els.themeToggle.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('github_daily_theme', next);
  });
}

async function loadMonths() {
  const data = await fetchJson('/data/months.json');
  state.months = data.months || [];
  els.monthSelect.innerHTML = state.months
    .map((m) => `<option value="${escapeHtml(m.month)}">${escapeHtml(m.month)} (${m.daysCount}天)</option>`)
    .join('');

  if (state.months.length > 0) {
    state.currentMonth = data.latestMonth || state.months[0].month;
    els.monthSelect.value = state.currentMonth;
    await loadMonth(state.currentMonth);
  } else {
    els.repoGrid.innerHTML = '<div class="empty-state">暂无归档数据，请先运行抓取任务。</div>';
  }
}

async function loadMonth(month) {
  state.currentMonth = month;
  const idx = await fetchJson(`/data/archive/${month}/index.json`);
  const days = idx.days || [];
  els.dateSelect.innerHTML = days
    .map((d) => `<option value="${escapeHtml(d.date)}">${escapeHtml(d.date)} (${d.totalRepos})</option>`)
    .join('');

  if (days.length > 0) {
    state.currentDate = days[0].date;
    els.dateSelect.value = state.currentDate;
    await loadDaily(month, state.currentDate);
  }
}

async function loadDaily(month, date) {
  state.currentDate = date;
  state.dailyData = await fetchJson(`/data/archive/${month}/${date}.json`);
  state.activeHotspot = 'all';
  renderHotspotTabs();
  renderRepos();
}

function renderHotspotTabs() {
  const hotspots = state.dailyData?.hotspots || [];
  const total = state.dailyData?.totalRepos || 0;
  const tabs = [{ id: 'all', label: '全部热点', icon: '🌐', count: total }, ...hotspots];

  els.hotspotTabs.innerHTML = tabs
    .map(
      (t) => `<button class="tab-btn ${state.activeHotspot === t.id ? 'active' : ''}" data-hotspot="${escapeHtml(t.id)}">${escapeHtml(t.icon)} ${escapeHtml(t.label)} (${t.count})</button>`
    )
    .join('');

  els.hotspotTabs.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeHotspot = btn.dataset.hotspot;
      renderHotspotTabs();
      renderRepos();
    });
  });
}

async function getSearchPool() {
  if (!state.searchAllMonths) {
    if (!state.searchIndexCache.has(state.currentMonth)) {
      const idx = await fetchJson(`/data/archive/${state.currentMonth}/search-index.json`);
      state.searchIndexCache.set(state.currentMonth, idx.items || []);
    }
    return state.searchIndexCache.get(state.currentMonth);
  }

  const all = [];
  for (const m of state.months) {
    if (!state.searchIndexCache.has(m.month)) {
      const idx = await fetchJson(`/data/archive/${m.month}/search-index.json`).catch(() => ({ items: [] }));
      state.searchIndexCache.set(m.month, idx.items || []);
    }
    all.push(...state.searchIndexCache.get(m.month));
  }
  const dedup = new Map();
  for (const item of all) {
    if (!dedup.has(item.full_name)) dedup.set(item.full_name, item);
  }
  return Array.from(dedup.values());
}

async function renderRepos() {
  const q = state.searchQuery.trim().toLowerCase();

  if (q) {
    const pool = await getSearchPool();
    const matched = pool.filter((item) => {
      const hay = [
        item.full_name,
        item.description,
        item.oneLiner,
        item.language,
        ...(item.topics || [])
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    els.searchBanner.hidden = false;
    els.searchBanner.textContent = `🔍 关键词「${state.searchQuery}」在${state.searchAllMonths ? '全量归档月份' : state.currentMonth + ' 月'}中共命中 ${matched.length} 个项目`;
    els.metaStats.textContent = `搜索模式 · ${matched.length} 条结果`;
    renderCards(matched, true);
    return;
  }

  els.searchBanner.hidden = true;
  const repos = state.dailyData?.repos || [];
  const filtered =
    state.activeHotspot === 'all'
      ? repos
      : repos.filter((r) => (r.hotspots || []).includes(state.activeHotspot));

  els.metaStats.textContent = `归档 ${state.currentDate} · 共 ${filtered.length} 个热门项目`;
  renderCards(filtered, false);
}

function renderCards(list, isSearchResult) {
  if (!list.length) {
    els.repoGrid.innerHTML = '<div class="empty-state">没有匹配的项目，请更换关键词或热点分类。</div>';
    return;
  }

  const favMap = getFavoritesMap();
  els.repoGrid.innerHTML = list
    .map((repo) => {
      const fullName = repo.full_name;
      const isSaved = Boolean(favMap[fullName]);
      const summary = repo.summary || {};
      const oneLiner = summary.oneLiner || repo.oneLiner || repo.description || '开源热门项目';
      const caps = summary.capabilities || [];
      const quickStart = summary.quickStart || '';
      const deepwiki = repo.assistants?.deepwiki || `https://deepwiki.com/${fullName}`;
      const gitingest = repo.assistants?.gitingest || `https://gitingest.com/${fullName}`;

      return `
        <article class="repo-card">
          <div class="repo-head">
            <div class="repo-title-wrap">
              ${repo.avatar ? `<img class="repo-avatar" src="${escapeHtml(repo.avatar)}" alt="" loading="lazy">` : ''}
              <a class="repo-name" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noopener">${escapeHtml(fullName)}</a>
            </div>
            <div class="repo-badges">
              ${repo.starsToday > 0 ? `<span class="repo-stars-today">🔥 +${formatNumber(repo.starsToday)}</span>` : ''}
              <span class="repo-stars">⭐ ${formatNumber(repo.stars)}</span>
            </div>
          </div>

          <p class="repo-oneliner">${escapeHtml(oneLiner)}</p>

          ${caps.length ? `<ul class="cap-list">${caps.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : ''}

          ${quickStart ? `<div class="quick-cmd">$ ${escapeHtml(quickStart)}</div>` : ''}

          <div class="repo-tags">
            ${repo.language ? `<span class="tag is-lang">${escapeHtml(repo.language)}</span>` : ''}
            ${isSearchResult && repo.lastDate ? `<span class="tag">📅 ${escapeHtml(repo.lastDate)}</span>` : ''}
            ${(repo.topics || []).slice(0, 4).map((t) => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}
          </div>

          <div class="repo-actions">
            <button class="btn-ai" data-ask-repo="${escapeHtml(fullName)}">🤖 AI 问答</button>
            <button class="btn-fav ${isSaved ? 'is-saved' : ''}" data-fav-toggle="${escapeHtml(fullName)}">${isSaved ? '★ 已收藏' : '☆ 收藏'}</button>
            <a class="btn-link" href="${escapeHtml(deepwiki)}" target="_blank" rel="noopener">DeepWiki ↗</a>
            <a class="btn-link" href="${escapeHtml(gitingest)}" target="_blank" rel="noopener">GitIngest ↗</a>
          </div>
        </article>
      `;
    })
    .join('');

  els.repoGrid.querySelectorAll('[data-ask-repo]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repoObj = list.find((r) => r.full_name === btn.dataset.askRepo);
      if (repoObj) openDrawer(repoObj);
    });
  });

  els.repoGrid.querySelectorAll('[data-fav-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const repoObj = list.find((r) => r.full_name === btn.dataset.favToggle);
      if (repoObj) toggleFavorite(repoObj);
    });
  });
}

function openDrawer(repo) {
  state.activeRepo = repo;
  updateModeBadge();
  els.drawerRepoName.textContent = repo.full_name;
  els.drawerGithubLink.href = repo.html_url || `https://github.com/${repo.full_name}`;
  els.drawerDeepwikiLink.href = `https://deepwiki.com/${repo.full_name}`;
  els.drawerGitingestLink.href = `https://gitingest.com/${repo.full_name}`;
  els.drawerMessages.innerHTML = `<div class="msg assistant"><p>已就绪！你可以点击上方快捷问题，或输入任何关于 <strong>${escapeHtml(repo.full_name)}</strong> 的问题。</p></div>`;
  els.drawerBackdrop.hidden = false;
  els.aiDrawer.classList.add('open');
  els.aiDrawer.setAttribute('aria-hidden', 'false');
}

function closeDrawer() {
  els.aiDrawer.classList.remove('open');
  els.aiDrawer.setAttribute('aria-hidden', 'true');
  els.drawerBackdrop.hidden = true;
}

async function askAssistant(question) {
  if (!state.activeRepo || !question.trim()) return;
  const userMsg = document.createElement('div');
  userMsg.className = 'msg user';
  userMsg.textContent = question;
  els.drawerMessages.appendChild(userMsg);

  const loadingMsg = document.createElement('div');
  loadingMsg.className = 'msg assistant';
  loadingMsg.innerHTML = '<p>正在拉取仓库上下文并分析...</p>';
  els.drawerMessages.appendChild(loadingMsg);
  els.drawerMessages.scrollTop = els.drawerMessages.scrollHeight;

  const aiConfig = getSavedAiConfig();
  els.drawerSendBtn.disabled = true;
  try {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repo: state.activeRepo.full_name,
        question,
        aiConfig: aiConfig.apiKey ? aiConfig : undefined,
        context: {
          description: state.activeRepo.description,
          language: state.activeRepo.language,
          topics: state.activeRepo.topics,
          summary: state.activeRepo.summary
        }
      })
    });
    const data = await res.json();
    if (res.ok) {
      updateModeBadge(data.mode);
      const rawAnswer = data.answer || '未返回有效内容';
      loadingMsg.innerHTML = `${renderMarkdown(rawAnswer)}<div class="msg-actions"><button type="button" class="msg-save-btn">📝 采纳并收藏沉淀</button></div>`;
      const saveBtn = loadingMsg.querySelector('.msg-save-btn');
      saveBtn?.addEventListener('click', () => {
        upsertFavorite(state.activeRepo, rawAnswer);
        saveBtn.textContent = '✅ 已存入收藏夹';
        saveBtn.disabled = true;
        renderRepos();
      });
    } else {
      loadingMsg.innerHTML = renderMarkdown(`**请求失败**：${data.error || res.status}`);
    }
  } catch (err) {
    loadingMsg.innerHTML = renderMarkdown(`**网络或服务异常**：${err.message}`);
  } finally {
    els.drawerSendBtn.disabled = false;
    els.drawerMessages.scrollTop = els.drawerMessages.scrollHeight;
  }
}

function bindEvents() {
  els.monthSelect.addEventListener('change', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    loadMonth(els.monthSelect.value);
  });
  els.dateSelect.addEventListener('change', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    loadDaily(state.currentMonth, els.dateSelect.value);
  });
  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value;
    renderRepos();
  });
  els.searchAllMonths.addEventListener('change', () => {
    state.searchAllMonths = els.searchAllMonths.checked;
    if (state.searchQuery.trim()) renderRepos();
  });
  els.favoritesBtn.addEventListener('click', openFavDrawer);
  els.closeFavDrawerBtn.addEventListener('click', closeFavDrawer);
  els.favBackdrop.addEventListener('click', closeFavDrawer);
  els.closeDrawerBtn.addEventListener('click', closeDrawer);
  els.drawerBackdrop.addEventListener('click', closeDrawer);
  els.aiConfigBtn.addEventListener('click', openAiModal);
  els.drawerConfigBtn.addEventListener('click', openAiModal);
  els.closeAiModalBtn.addEventListener('click', closeAiModal);
  els.aiModalBackdrop.addEventListener('click', (e) => {
    if (e.target === els.aiModalBackdrop) closeAiModal();
  });
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = AI_PRESETS[btn.dataset.preset];
      if (!preset) return;
      els.aiBaseUrlInput.value = preset.baseUrl;
      els.aiModelInput.value = preset.model;
    });
  });
  els.aiConfigForm.addEventListener('submit', (e) => {
    e.preventDefault();
    localStorage.setItem(
      'github_daily_ai_config',
      JSON.stringify({
        baseUrl: els.aiBaseUrlInput.value.trim(),
        model: els.aiModelInput.value.trim(),
        apiKey: els.aiApiKeyInput.value.trim(),
        githubToken: els.syncGithubTokenInput.value.trim(),
        noteflowRepo: els.syncNoteflowRepoInput.value.trim() || 'rowkin/noteflow-data',
        kbRepo: els.syncKbRepoInput.value.trim() || 'rowkin/knowledge-base'
      })
    );
    updateModeBadge();
    closeAiModal();
  });
  els.clearAiConfigBtn.addEventListener('click', () => {
    localStorage.removeItem('github_daily_ai_config');
    els.aiBaseUrlInput.value = '';
    els.aiModelInput.value = '';
    els.aiApiKeyInput.value = '';
    els.syncGithubTokenInput.value = '';
    els.syncNoteflowRepoInput.value = 'rowkin/noteflow-data';
    els.syncKbRepoInput.value = 'rowkin/knowledge-base';
    updateModeBadge();
    closeAiModal();
  });
  document.querySelectorAll('.prompt-chip').forEach((chip) => {
    chip.addEventListener('click', () => askAssistant(chip.dataset.q));
  });
  els.drawerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = els.drawerInput.value.trim();
    if (!q) return;
    els.drawerInput.value = '';
    askAssistant(q);
  });
}

initTheme();
updateFavBadge();
bindEvents();
loadMonths().catch((err) => {
  els.repoGrid.innerHTML = `<div class="empty-state">加载失败：${escapeHtml(err.message)}</div>`;
});
