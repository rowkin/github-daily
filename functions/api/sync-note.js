const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

const KB_CATEGORIES = new Set([
  'specflow',
  'ai-engineering',
  'java',
  'frontend',
  'python',
  'devops',
  'cli',
  'git-collab',
  'tools',
  'network',
  'database'
]);

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

function sanitizeFileName(name = '') {
  return String(name)
    .replace(/[\\/:*?"<>|\r\n]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'note';
}

function toSlug(name = '') {
  const clean = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return clean || `repo-${Date.now().toString(36)}`;
}

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export function buildNoteFlowMarkdown({ id, title, category, tags, content, sourceUrl }) {
  const nowIso = new Date().toISOString();
  const safeTitle = String(title || '').replace(/"/g, '\\"');
  return `---
id: "${id}"
title: "${safeTitle}"
type: "clip"
category: "${category || 'GitHub热点'}"
tags: ${JSON.stringify(tags || [])}
isPinned: false
sourceUrl: "${sourceUrl || ''}"
createdAt: "${nowIso}"
updatedAt: "${nowIso}"
---

${content}
`;
}

export function buildKnowledgeBaseMarkdown({ title, summary, category, tags, content }) {
  const dateStr = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const safeTitle = String(title || '').replace(/"/g, '\\"');
  const safeSummary = String(summary || title || '').replace(/"/g, '\\"');
  return `---
title: "${safeTitle}"
summary: "${safeSummary}"
date: "${dateStr}"
category: "${category}"
tags: ${JSON.stringify((tags || []).slice(0, 6))}
---

# ${title}

${content}
`;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestPost(contextReq) {
  try {
    const { request, env } = contextReq;
    const body = await request.json().catch(() => null);
    if (!body || !body.target || !body.title || !body.content) {
      return jsonResponse({ error: '缺少必要参数 target / title / content' }, 400);
    }

    const token = (body.githubToken || env?.GITHUB_SYNC_TOKEN || '').trim();
    const target = body.target; // 'noteflow' | 'knowledge-base'
    const repoSlug = (
      body.targetRepo ||
      (target === 'knowledge-base' ? 'rowkin/knowledge-base' : 'rowkin/noteflow-data')
    ).trim();

    if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repoSlug)) {
      return jsonResponse({ error: '目标 GitHub 仓库格式不合法，应为 owner/repo' }, 400);
    }

    let filePath = '';
    let markdown = '';

    if (target === 'noteflow') {
      const category = (body.category || 'GitHub热点').replace(/[\\:*?"<>|\r\n]/g, '').trim() || 'GitHub热点';
      const noteId = body.id || `gh-${Date.now().toString(36)}`;
      const shortId = noteId.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || 'gh';
      filePath = `${category}/${sanitizeFileName(body.title)}_${shortId}.md`;
      markdown = buildNoteFlowMarkdown({
        id: noteId,
        title: body.title,
        category,
        tags: body.tags || ['GitHub', '开源项目'],
        content: body.content,
        sourceUrl: body.sourceUrl || ''
      });
    } else if (target === 'knowledge-base') {
      const category = KB_CATEGORIES.has(body.category) ? body.category : 'ai-engineering';
      const slug = toSlug(body.slug || body.repoName || body.title);
      filePath = `site/${category}/${slug}.md`;
      markdown = buildKnowledgeBaseMarkdown({
        title: body.title,
        summary: body.summary || '',
        category,
        tags: body.tags || ['GitHub', '开源项目'],
        content: body.content
      });
    } else {
      return jsonResponse({ error: `不支持的同步目标: ${target}` }, 400);
    }

    if (!token) {
      return jsonResponse({
        error: '未配置 GitHub PAT，请点击右上角「⚙️ 配置」填写具备 repo 权限的 Token 后重试（下方仍可一键复制 Markdown 手动导入）。',
        previewPath: filePath,
        markdown
      }, 401);
    }

    const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
    const apiUrl = `https://api.github.com/repos/${repoSlug}/contents/${encodedPath}`;
    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'github-daily-sync/1.0'
    };

    // 检查文件是否已存在以获取 sha
    let existingSha;
    const checkRes = await fetch(apiUrl, { headers: ghHeaders });
    if (checkRes.ok) {
      const existing = await checkRes.json();
      existingSha = existing.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: ghHeaders,
      body: JSON.stringify({
        message: `chore(${target}): archive ${body.title} from github-daily`,
        content: toBase64Utf8(markdown),
        ...(existingSha ? { sha: existingSha } : {})
      })
    });

    const putJson = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      return jsonResponse({
        error: `GitHub 写入失败 (HTTP ${putRes.status}): ${putJson.message || '请检查 PAT 权限'}`
      }, putRes.status >= 400 ? putRes.status : 500);
    }

    return jsonResponse({
      success: true,
      target,
      repo: repoSlug,
      path: filePath,
      htmlUrl: putJson.content?.html_url || `https://github.com/${repoSlug}/blob/main/${filePath}`
    });
  } catch (err) {
    return jsonResponse({ error: `同步异常: ${err.message}` }, 500);
  }
}
