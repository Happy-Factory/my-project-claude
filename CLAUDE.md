# Project Instructions

## 技術スタック

| 領域 | 構成 | 場所 |
|---|---|---|
| フロントエンド | React 18 + Vite（SPA） | `src/main.tsx`、`src/components/`、`src/services/` |
| API サーバー | Express 5（Controllers / Services / Repositories、依存性注入） | `src/server/` |
| API 契約（サーバーとクライアントで共有） | 型と定数のみ（Express・Node に依存しない） | `src/api/contract.ts` |
| DB | PostgreSQL + Prisma 7 | `prisma/`（生成クライアントは `src/server/generated/`、git 管理外） |
| 言語 | TypeScript | |
| テスト | Jest + React Testing Library、API は supertest | `tests/` |
| フォーマッタ | Prettier（行長 100）。ESLint は未導入 | |
| ドキュメント | API リファレンスと運用ガイド | `docs/`（目次は `docs/README.md`） |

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

型とエラーコードの正本は `src/api/contract.ts`（`SuccessBody` / `ErrorBody`、`ERROR_CODES`）。

- エラーコードは文字列で直接書かず、`ERROR_CODES.XXX` を使う（打ち間違いを型チェックで検出するため）
- 新しいエラーコードやレスポンスの型は、まず `contract.ts` に追加する
- `contract.ts` に Express・Node・Prisma を import しない。クライアントのバンドルにも含まれるため
- テストではエラーコードをあえて文字列（`'REFRESH_RACE'` など）で検証する。定数の値がうっかり変わったときに気付けるようにするため

## ドキュメント

- `docs/api/`: API リファレンス（エンドポイント、エラーコード、Cookie、クライアントの動作）
- `docs/operations/`: 運用ガイド（環境変数、`TRUST_PROXY`、レート制限、マイグレーション）
- API の振る舞い（ステータス、エラーコード、Cookie、環境変数）を変えたときは、同じ PR で `docs/` も更新する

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

## テスト方針
- TDD(テスト駆動開発)を採用
- 新機能はテスト → 実装 → リファクタリングの順
- テストなしの実装コードは作成しない
- テスト実行コマンド: `pnpm test`
- テスト実行後、結果を必ず報告すること
