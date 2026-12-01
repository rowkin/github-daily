import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCapabilitiesFromReadme } from '../scripts/crawl.mjs';
import { onRequestPost } from '../functions/api/ask.js';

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
