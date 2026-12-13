# Project Instructions

## 技術スタック

| 領域 | 構成 | 場所 |
|---|---|---|
| フロントエンド | React 18 + Vite（SPA） | `src/main.tsx`、`src/components/`、`src/services/` |
| API サーバー | Express 5（Controllers / Services / Repositories、依存性注入） | `src/server/` |
| DB | PostgreSQL + Prisma 7 | `prisma/`（生成クライアントは `src/server/generated/`、git 管理外） |
| 言語 | TypeScript | |
| テスト | Jest + React Testing Library、API は supertest | `tests/` |
| フォーマッタ | Prettier（行長 100）。ESLint は未導入 | |

## コマンド

```bash
npm run dev              # フロントエンド（/api は localhost:3000 にプロキシ）
npm run dev:server       # API サーバー（.env を読む。.env.example 参照）
npm run prisma:migrate   # マイグレーション適用。`prisma migrate dev` はベースラインのため DB リセットを提案するので使わない
npm run format:check     # 整形チェック
npm run typecheck        # 型チェック
npm test                 # テスト（test:coverage は 80% のしきい値付き。CI はこちら）
```

## API レスポンス形式

`src/api/CLAUDE.md` の形式に従う（実装は `src/server/http/response.ts` の `ok()` / `fail()`）。

- 成功: `{ success: true, data, timestamp, version }`
- エラー: `{ success: false, error: { code, message, details? }, timestamp }`

コミットメッセージは Conventional Commits に従うこと。

## Git Workflow

- ブランチ命名: feature/*, fix/*, chore/*, exp/*
- Issue関連ブランチ: feature/issue-<番号>
- コミットメッセージ: Conventional Commits (feat: fix: chore: refactor: test: docs:)
- mainへの直接コミット禁止
- PR作成前に必ずlint+testを実行: `npm run format:check && npm run typecheck && npm test`（ESLint 未導入のため、lint は整形チェックと型チェックで代替）

## Issue駆動開発フロー

Issue番号を指定された場合:
1. `gh issue view <番号>` で内容を読む
2. `feature/issue-<番号>` ブランチを作成
3. 実装
4. lint+test（上記のコマンド）をパスさせる
5. Conventional Commitsでコミット
6. `gh pr create` でIssueを参照するPRを作成

## コミットメッセージフォーマット

```
<type>(<scope>): <subject>

<body>

<footer>
```

Types:
- feat: 新機能
- fix: バグ修正
- chore: 設定変更、依存関係更新
- docs: ドキュメント更新
- refactor: リファクタリング
- test: テスト追加・修正
- perf: パフォーマンス改善

## 危険な操作

以下は `.claude/settings.json` の `deny` リストで禁止されています。明示的に外さない限り実行されません。

- `git push --force` / `git push -f`
- `git reset --hard`
- `git clean -fd`
- `git branch -D`
- `git checkout --`
