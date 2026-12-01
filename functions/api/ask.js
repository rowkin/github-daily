const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

async function fetchLiveReadme(fullName) {
  for (const branch of ['main', 'master']) {
    for (const file of ['README.md', 'readme.md', 'README_CN.md']) {
      try {
        const res = await fetch(`https://raw.githubusercontent.com/${fullName}/${branch}/${file}`, {
          signal: AbortSignal.timeout(5000)
        });
        if (res.ok) {
          const text = await res.text();
          if (text && text.length > 40) return text.slice(0, 6000);
        }
      } catch {
        // continue
      }
    }
  }
  return '';
}

function cleanHeadingText(str = '') {
  return String(str)
    .replace(/^#+\s*/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&middot;/gi, '·')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildFallbackAnswer(repo, question, context, readmeText) {
  const q = (question || '').toLowerCase();
  const lines = (readmeText || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const codeBlocks = [];
  const codeRegex = /```(?:bash|sh|shell|zsh|js|ts|python|yaml)?\n([\s\S]*?)```/gi;
  let match;
  while ((match = codeRegex.exec(readmeText || '')) !== null && codeBlocks.length < 2) {
    codeBlocks.push(match[1].trim().slice(0, 260));
  }

  const headings = lines
    .filter((l) => /^#{1,3}\s+/.test(l))
    .map(cleanHeadingText)
    .filter((h) => h.length > 1)
    .slice(0, 8);
  const summaryCaps = context?.summary?.capabilities || [];

  const sections = [
    `### 📦 ${repo} 仓库实时解析`,
    context?.description ? `**项目简介**：${context.description}` : '',
    summaryCaps.length ? `**核心能力**：\n${summaryCaps.map((c) => `- ${c}`).join('\n')}` : '',
    headings.length ? `**README 结构目录**：\n${headings.map((h) => `- ${h}`).join('\n')}` : '',
    (q.includes('安装') || q.includes('运行') || q.includes('使用') || q.includes('start') || q.includes('install') || codeBlocks.length)
      ? `**参考命令 / 用法片段**：\n\`\`\`bash\n${codeBlocks[0] || context?.summary?.quickStart || `git clone https://github.com/${repo}.git`}\n\`\`\``
      : '',
    `> 💡 当前使用内置 README 实时解析模式。如需大模型深度问答，可点击页面右上角「⚙️ AI 配置」填入自有 API Key，或点击上方 **DeepWiki** / **GitIngest** 一键进入开源 AI 源码助手。`
  ].filter(Boolean);

  return sections.join('\n\n');
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestPost(contextReq) {
  try {
    const { request, env } = contextReq;
    const body = await request.json().catch(() => null);
    if (!body || !body.repo || !body.question) {
      return jsonResponse({ error: '缺少必要参数 repo 或 question' }, 400);
    }

    const repo = String(body.repo).trim();
    if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
      return jsonResponse({ error: '仓库名格式不合法，应为 owner/repo' }, 400);
    }

    const question = String(body.question).trim().slice(0, 1000);
    const repoCtx = body.context || {};
    const readmeText = await fetchLiveReadme(repo);

    const systemPrompt = `你是一个资深开源技术架构师。请基于以下 GitHub 仓库的实时信息，用清晰简洁的中文回答用户问题。如果信息不足请如实说明，不要编造不存在的 API 或命令。`;
    const userPrompt = `仓库：${repo}
语言：${repoCtx.language || '未知'}
标签：${(repoCtx.topics || []).join(', ')}
简介：${repoCtx.description || ''}
已知能力摘要：${(repoCtx.summary?.capabilities || []).join('；')}

README 节选：
${(readmeText || repoCtx.summary?.readmeExcerpt || '暂无 README').slice(0, 4500)}

用户问题：${question}`;

    // 1. 优先使用用户前端传入的自定义 AI 配置，其次使用服务端环境变量
    const clientAi = body.aiConfig || {};
    const apiKey = (clientAi.apiKey || env?.AI_API_KEY || env?.OPENAI_API_KEY || '').trim();
    if (apiKey) {
      const baseUrl = (clientAi.baseUrl || env?.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
      const model = (clientAi.model || env?.AI_MODEL || 'gpt-4o-mini').trim();
      const aiRes = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ]
        })
      });

      if (aiRes.ok) {
        const aiJson = await aiRes.json();
        const answer = aiJson?.choices?.[0]?.message?.content;
        if (answer) {
          return jsonResponse({ answer, mode: clientAi.apiKey ? 'custom-llm' : 'llm', model });
        }
      } else {
        const errText = await aiRes.text().catch(() => '');
        return jsonResponse({ error: `大模型接口返回 HTTP ${aiRes.status}: ${errText.slice(0, 160)}` }, 502);
      }
    }

    // 2. 其次尝试 Cloudflare Workers AI Binding（带异常降级，避免模型下线影响可用性）
    if (env?.AI && typeof env.AI.run === 'function') {
      const cfModels = [
        env.CF_AI_MODEL,
        '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
        '@cf/qwen/qwen2.5-coder-32b-instruct',
        '@cf/meta/llama-3.2-3b-instruct'
      ].filter(Boolean);
      for (const cfModel of cfModels) {
        try {
          const cfRes = await env.AI.run(cfModel, {
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ]
          });
          if (cfRes?.response) {
            return jsonResponse({ answer: cfRes.response, mode: 'workers-ai', model: cfModel });
          }
        } catch (aiErr) {
          console.warn(`[ask] Workers AI (${cfModel}) 不可用:`, aiErr.message);
        }
      }
    }

    // 3. 兜底：实时 README 结构化解析（零密钥可用）
    const fallback = buildFallbackAnswer(repo, question, repoCtx, readmeText);
    return jsonResponse({ answer: fallback, mode: 'readme-analysis' });
  } catch (err) {
    return jsonResponse({ error: `服务异常: ${err.message}` }, 500);
  }
}
