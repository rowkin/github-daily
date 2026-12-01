# GitHub Daily (`github-daily`)

GitHub 每日热点项目聚合、仓库能力速览、按月归档与 AI 问答助手站点。

## 核心能力
- **热点分类**：AI Agent & LLM、开发效率 & CLI、前端 & 全栈、系统 & DevOps、近期新锐飙升
- **能力速览**：自动提取仓库定位、核心特性列表、技术栈与快速上手命令
- **开源 AI 助手联动**：一键直达 DeepWiki / GitIngest，内置 Cloudflare Pages Function `/api/ask` 实时问答抽屉
- **全局搜索 & 按月归档**：数据按 `data/archive/YYYY-MM/` 物理切分，支持当月秒搜与跨月按需检索
- **浅色/深色主题**：默认浅色主题，支持右上角一键切换

## 常用命令
```bash
npm run crawl   # 抓取当日 GitHub 热点并更新按月归档
npm test        # 运行单元测试
npm run build   # 构建静态产物至 dist/
npm run deploy  # 部署至 Cloudflare Pages
```
