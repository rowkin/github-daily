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
  themeToggle: document.getElementById('themeToggle'),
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

  els.repoGrid.innerHTML = list
    .map((repo) => {
      const fullName = repo.full_name;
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
            <span class="repo-stars">⭐ ${formatNumber(repo.stars)}</span>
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
            <button class="btn-ai" data-ask-repo="${escapeHtml(fullName)}">🤖 AI 问答分析</button>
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
}

function openDrawer(repo) {
  state.activeRepo = repo;
  els.drawerRepoName.textContent = repo.full_name;
  els.drawerGithubLink.href = repo.html_url || `https://github.com/${repo.full_name}`;
  els.drawerDeepwikiLink.href = `https://deepwiki.com/${repo.full_name}`;
  els.drawerGitingestLink.href = `https://gitingest.com/${repo.full_name}`;
  els.drawerMessages.innerHTML = `<div class="msg assistant">已就绪！你可以点击上方快捷问题，或输入任何关于 <strong>${escapeHtml(repo.full_name)}</strong> 的问题。</div>`;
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
  loadingMsg.textContent = '正在拉取仓库上下文并分析...';
  els.drawerMessages.appendChild(loadingMsg);
  els.drawerMessages.scrollTop = els.drawerMessages.scrollHeight;

  els.drawerSendBtn.disabled = true;
  try {
    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repo: state.activeRepo.full_name,
        question,
        context: {
          description: state.activeRepo.description,
          language: state.activeRepo.language,
          topics: state.activeRepo.topics,
          summary: state.activeRepo.summary
        }
      })
    });
    const data = await res.json();
    loadingMsg.textContent = res.ok ? (data.answer || '未返回有效内容') : `请求失败：${data.error || res.status}`;
  } catch (err) {
    loadingMsg.textContent = `网络或服务异常：${err.message}`;
  } finally {
    els.drawerSendBtn.disabled = false;
    els.drawerMessages.scrollTop = els.drawerMessages.scrollHeight;
  }
}

function bindEvents() {
  els.monthSelect.addEventListener('change', () => loadMonth(els.monthSelect.value));
  els.dateSelect.addEventListener('change', () => loadDaily(state.currentMonth, els.dateSelect.value));
  els.searchInput.addEventListener('input', () => {
    state.searchQuery = els.searchInput.value;
    renderRepos();
  });
  els.searchAllMonths.addEventListener('change', () => {
    state.searchAllMonths = els.searchAllMonths.checked;
    if (state.searchQuery.trim()) renderRepos();
  });
  els.closeDrawerBtn.addEventListener('click', closeDrawer);
  els.drawerBackdrop.addEventListener('click', closeDrawer);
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
bindEvents();
loadMonths().catch((err) => {
  els.repoGrid.innerHTML = `<div class="empty-state">加载失败：${escapeHtml(err.message)}</div>`;
});
