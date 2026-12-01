import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

export const HOTSPOTS = [
  {
    id: 'ai-agent',
    label: 'AI Agent & LLM',
    icon: '🤖',
    query: 'topic:llm stars:>300'
  },
  {
    id: 'dev-tools',
    label: '开发效率 & CLI',
    icon: '⚡',
    query: 'topic:cli stars:>300'
  },
  {
    id: 'frontend',
    label: '前端 & 全栈',
    icon: '🎨',
    query: 'topic:react stars:>500'
  },
  {
    id: 'infra',
    label: '系统 & DevOps',
    icon: '🛠️',
    query: 'topic:docker stars:>500'
  },
  {
    id: 'trending',
    label: '近期新锐飙升',
    icon: '🔥',
    query: 'stars:>200'
  }
];

function getDateStrings(now = new Date()) {
  const iso = new Date(now.getTime() + 8 * 3600 * 1000).toISOString();
  const dateStr = iso.slice(0, 10); // YYYY-MM-DD (UTC+8)
  const monthStr = iso.slice(0, 7); // YYYY-MM
  const lookback = new Date(now.getTime() - 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  return { dateStr, monthStr, lookback };
}

function githubHeaders() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'github-daily-crawler/1.0'
  };
  const token = process.env.GH_PAT || process.env.GITHUB_TOKEN;
  if (token && token.length > 10 && !token.includes('invalid')) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchReadmeText(fullName, defaultBranch = 'main') {
  const branches = [defaultBranch, 'main', 'master'].filter(Boolean);
  for (const branch of [...new Set(branches)]) {
    for (const filename of ['README.md', 'readme.md', 'README_CN.md']) {
      try {
        const url = `https://raw.githubusercontent.com/${fullName}/${branch}/${filename}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const text = await res.text();
          if (text && text.length > 40) return text.slice(0, 6000);
        }
      } catch {
        // try next
      }
    }
  }
  return '';
}

function cleanMarkdownText(str = '') {
  return String(str)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&middot;/gi, '·')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractCapabilitiesFromReadme(repo, readmeText) {
  const cleanLines = (readmeText || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('[![') && !l.startsWith('---'));

  const bullets = cleanLines
    .filter((l) => /^[-*•]\s+/.test(l))
    .map((l) => cleanMarkdownText(l.replace(/^[-*•]\s+/, '')))
    .filter((l) => l.length >= 12 && l.length <= 140)
    .slice(0, 4);

  // 提取安装/启动命令
  const codeMatch = (readmeText || '').match(/```(?:bash|sh|shell|zsh)?\n([^`]{4,180})\n```/i);
  const quickStart = codeMatch ? codeMatch[1].trim().split('\n')[0] : '';

  const capabilities = bullets.length > 0
    ? bullets
    : [
        repo.description || `${repo.full_name} 开源项目`,
        repo.language ? `核心技术栈：${repo.language}` : '多语言 / 跨平台开源实现',
        repo.topics?.length ? `覆盖方向：${repo.topics.slice(0, 4).join(' / ')}` : '社区活跃维护中'
      ];

  const oneLiner = repo.description
    ? repo.description
    : (cleanLines.find((l) => !l.startsWith('#') && l.length > 20) || `${repo.full_name} 热门开源仓库`);

  return {
    oneLiner: oneLiner.slice(0, 180),
    capabilities,
    quickStart,
    readmeExcerpt: cleanLines.slice(0, 12).join('\n').slice(0, 800)
  };
}

async function summarizeWithLLM(repo, readmeText) {
  const apiKey = process.env.AI_API_KEY || process.env.OPENAI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  if (!apiKey) return null;

  try {
    const prompt = `请用简洁中文总结这个 GitHub 仓库的能力，返回严格 JSON：{"oneLiner":"一句话定位(40字内)","capabilities":["能力1","能力2","能力3"]}\n仓库：${repo.full_name}\n描述：${repo.description || ''}\n语言：${repo.language || ''}\nREADME节选：\n${readmeText.slice(0, 2000)}`;
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }]
      }),
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);
    if (parsed.oneLiner && Array.isArray(parsed.capabilities)) {
      return parsed;
    }
  } catch {
    // fallback to deterministic extraction
  }
  return null;
}

async function fetchHotspotRepos(hotspot, lookback) {
  const q = `${hotspot.query} pushed:>=${lookback}`;
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=8`;
  try {
    const data = await fetchJson(url, { headers: githubHeaders() });
    return (data.items || []).map((item) => ({
      id: item.id,
      full_name: item.full_name,
      name: item.name,
      owner: item.owner?.login || item.full_name.split('/')[0],
      avatar: item.owner?.avatar_url || '',
      html_url: item.html_url,
      description: item.description || '',
      language: item.language || 'Unknown',
      stars: item.stargazers_count || 0,
      forks: item.forks_count || 0,
      open_issues: item.open_issues_count || 0,
      topics: Array.isArray(item.topics) ? item.topics.slice(0, 6) : [],
      license: item.license?.spdx_id || item.license?.name || '',
      default_branch: item.default_branch || 'main',
      pushed_at: item.pushed_at,
      hotspot: hotspot.id,
      hotspotLabel: hotspot.label
    }));
  } catch (err) {
    console.warn(`[crawl] 热点 ${hotspot.id} 抓取失败: ${err.message}`);
    return [];
  }
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export async function runCrawl() {
  const { dateStr, monthStr, lookback } = getDateStrings();
  console.log(`[crawl] 开始抓取 ${dateStr} (归档月份 ${monthStr}, 近14天活跃 >= ${lookback})`);

  const seen = new Map();
  for (const hotspot of HOTSPOTS) {
    const repos = await fetchHotspotRepos(hotspot, lookback);
    for (const repo of repos) {
      if (!seen.has(repo.full_name)) {
        seen.set(repo.full_name, { ...repo, hotspots: [hotspot.id] });
      } else {
        const existing = seen.get(repo.full_name);
        if (!existing.hotspots.includes(hotspot.id)) {
          existing.hotspots.push(hotspot.id);
        }
      }
    }
  }

  const uniqueRepos = Array.from(seen.values());
  if (uniqueRepos.length === 0) {
    throw new Error('未获取到任何 GitHub 热门仓库，请检查网络或 API 限流');
  }

  console.log(`[crawl] 共去重获取 ${uniqueRepos.length} 个热门仓库，正在解析 README 与能力摘要...`);

  const enrichedRepos = [];
  for (const repo of uniqueRepos) {
    const readmeText = await fetchReadmeText(repo.full_name, repo.default_branch);
    const heuristic = extractCapabilitiesFromReadme(repo, readmeText);
    const llmSummary = await summarizeWithLLM(repo, readmeText);

    enrichedRepos.push({
      ...repo,
      summary: {
        oneLiner: llmSummary?.oneLiner || heuristic.oneLiner,
        capabilities: llmSummary?.capabilities || heuristic.capabilities,
        quickStart: heuristic.quickStart,
        readmeExcerpt: heuristic.readmeExcerpt
      },
      assistants: {
        deepwiki: `https://deepwiki.com/${repo.full_name}`,
        gitingest: `https://gitingest.com/${repo.full_name}`
      }
    });
  }

  // 按 Stars 降序排序
  enrichedRepos.sort((a, b) => b.stars - a.stars);

  const monthDir = path.join(DATA_DIR, 'archive', monthStr);
  await fs.mkdir(monthDir, { recursive: true });

  // 1. 写入当日快照
  const dailyFile = path.join(monthDir, `${dateStr}.json`);
  const dailyPayload = {
    date: dateStr,
    month: monthStr,
    generatedAt: new Date().toISOString(),
    hotspots: HOTSPOTS.map(({ id, label, icon }) => ({
      id,
      label,
      icon,
      count: enrichedRepos.filter((r) => r.hotspots.includes(id)).length
    })),
    totalRepos: enrichedRepos.length,
    repos: enrichedRepos
  };
  await fs.writeFile(dailyFile, JSON.stringify(dailyPayload, null, 2), 'utf8');

  // 2. 更新当月日期清单 index.json
  const monthIndexPath = path.join(monthDir, 'index.json');
  const monthIndex = await readJsonSafe(monthIndexPath, { month: monthStr, days: [] });
  const dayEntry = {
    date: dateStr,
    totalRepos: enrichedRepos.length,
    topRepo: enrichedRepos[0]?.full_name || '',
    generatedAt: dailyPayload.generatedAt
  };
  const otherDays = (monthIndex.days || []).filter((d) => d.date !== dateStr);
  monthIndex.days = [dayEntry, ...otherDays].sort((a, b) => b.date.localeCompare(a.date));
  await fs.writeFile(monthIndexPath, JSON.stringify(monthIndex, null, 2), 'utf8');

  // 3. 更新当月搜索索引 search-index.json
  const searchIndexPath = path.join(monthDir, 'search-index.json');
  const prevSearch = await readJsonSafe(searchIndexPath, { month: monthStr, items: [] });
  const searchMap = new Map((prevSearch.items || []).map((item) => [item.full_name, item]));
  for (const r of enrichedRepos) {
    searchMap.set(r.full_name, {
      full_name: r.full_name,
      html_url: r.html_url,
      description: r.description,
      oneLiner: r.summary.oneLiner,
      language: r.language,
      stars: r.stars,
      hotspots: r.hotspots,
      topics: r.topics,
      lastDate: dateStr,
      month: monthStr
    });
  }
  const searchPayload = {
    month: monthStr,
    updatedAt: dailyPayload.generatedAt,
    items: Array.from(searchMap.values()).sort((a, b) => b.stars - a.stars)
  };
  await fs.writeFile(searchIndexPath, JSON.stringify(searchPayload, null, 2), 'utf8');

  // 4. 更新全局月份目录 months.json
  const monthsPath = path.join(DATA_DIR, 'months.json');
  const monthsData = await readJsonSafe(monthsPath, { months: [] });
  const otherMonths = (monthsData.months || []).filter((m) => m.month !== monthStr);
  const updatedMonths = [
    {
      month: monthStr,
      daysCount: monthIndex.days.length,
      reposCount: searchPayload.items.length,
      latestDate: monthIndex.days[0]?.date || dateStr
    },
    ...otherMonths
  ].sort((a, b) => b.month.localeCompare(a.month));

  await fs.writeFile(
    monthsPath,
    JSON.stringify({ updatedAt: dailyPayload.generatedAt, latestMonth: updatedMonths[0]?.month, months: updatedMonths }, null, 2),
    'utf8'
  );

  console.log(`[crawl] ✅ 已写入 ${dailyFile}，本月累计索引 ${searchPayload.items.length} 个仓库`);
  return dailyPayload;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCrawl().catch((err) => {
    console.error('[crawl] ❌ 执行失败:', err);
    process.exit(1);
  });
}
