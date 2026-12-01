import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCapabilitiesFromReadme } from '../scripts/crawl.mjs';
import { onRequestPost } from '../functions/api/ask.js';
import { onRequestPost as onSyncPost, buildNoteFlowMarkdown, buildKnowledgeBaseMarkdown } from '../functions/api/sync-note.js';

test('extractCapabilitiesFromReadme extracts bullets and quickStart', () => {
  const repo = {
    full_name: 'openai/codex',
    description: 'Lightweight coding agent that runs in your terminal',
    language: 'TypeScript',
    topics: ['ai-agent', 'cli']
  };
  const readme = `
# Codex
- Runs directly in terminal with zero setup
- Supports multi-model tool calling

\`\`\`bash
npm install -g @openai/codex
\`\`\`
`;
  const summary = extractCapabilitiesFromReadme(repo, readme);
  assert.equal(summary.oneLiner, repo.description);
  assert.equal(summary.capabilities.length, 2);
  assert.equal(summary.quickStart, 'npm install -g @openai/codex');
});

test('/api/ask validates missing payload and invalid repo', async () => {
  const badReq = new Request('https://example.com/api/ask', {
    method: 'POST',
    body: JSON.stringify({ repo: 'invalid-format', question: 'hi' })
  });
  const res = await onRequestPost({ request: badReq, env: {} });
  assert.equal(res.status, 400);
});

test('/api/ask returns structured fallback when no AI key is configured', async () => {
  const req = new Request('https://example.com/api/ask', {
    method: 'POST',
    body: JSON.stringify({
      repo: 'openai/codex',
      question: '如何安装使用？',
      context: {
        description: 'Terminal AI coding agent',
        language: 'TypeScript',
        summary: { capabilities: ['终端直接运行'], quickStart: 'npm i -g @openai/codex' }
      }
    })
  });
  const res = await onRequestPost({ request: req, env: {} });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.mode, 'readme-analysis');
  assert.ok(data.answer.includes('openai/codex'));
});

test('buildNoteFlowMarkdown and buildKnowledgeBaseMarkdown produce valid frontmatter', () => {
  const nf = buildNoteFlowMarkdown({
    id: 'gh-test',
    title: 'openai/codex',
    category: 'AI Agent',
    tags: ['GitHub'],
    content: '正文内容',
    sourceUrl: 'https://github.com/openai/codex'
  });
  assert.ok(nf.includes('type: "clip"'));
  assert.ok(nf.includes('category: "AI Agent"'));

  const kb = buildKnowledgeBaseMarkdown({
    title: 'openai/codex',
    summary: '终端 AI 编程助手',
    category: 'ai-engineering',
    tags: ['AI', 'CLI'],
    content: '正文内容'
  });
  assert.ok(kb.includes('category: "ai-engineering"'));
  assert.ok(kb.includes('summary: "终端 AI 编程助手"'));
});

test('/api/sync-note returns previewPath and markdown when PAT is omitted', async () => {
  const req = new Request('https://example.com/api/sync-note', {
    method: 'POST',
    body: JSON.stringify({
      target: 'knowledge-base',
      repoName: 'codex',
      title: 'OpenAI Codex',
      category: 'ai-engineering',
      content: '核心能力测试'
    })
  });
  const res = await onSyncPost({ request: req, env: {} });
  assert.equal(res.status, 401);
  const data = await res.json();
  assert.equal(data.previewPath, 'site/ai-engineering/codex.md');
  assert.ok(data.markdown.includes('category: "ai-engineering"'));
});
