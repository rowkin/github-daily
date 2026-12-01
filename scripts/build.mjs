import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function build() {
  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await fs.mkdir(DIST_DIR, { recursive: true });

  await copyDir(PUBLIC_DIR, DIST_DIR);

  try {
    await fs.access(DATA_DIR);
    await copyDir(DATA_DIR, path.join(DIST_DIR, 'data'));
  } catch {
    console.warn('[build] ⚠️ 未找到 data/ 目录，已跳过数据拷贝（请先运行 npm run crawl）');
  }

  console.log('[build] ✅ 构建完成 -> dist/');
}

build().catch((err) => {
  console.error('[build] ❌ 构建失败:', err);
  process.exit(1);
});
