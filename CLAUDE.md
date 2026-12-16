# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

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

テストを1件だけ実行する場合:

```bash
npx jest tests/server/services/auth-service.test.ts        # ファイル単位
npx jest -t "revokes every active token"                    # テスト名で絞り込み
```

`*.db.test.ts` という名前のテストは実 PostgreSQL が必要（`tests/server/db-test-client.ts` の `describeDb`）。
`DATABASE_URL` 未設定時は自動的に `describe.skip` される。ローカルで走らせるには `.env` の DB に向けて実行する。

## アーキテクチャ概要

認証 API（ログイン / リフレッシュトークンのローテーション / `/me`）を中心にした薄い SPA + Express API。

- **DI は手配線**: `src/server/index.ts` が Prisma クライアントを作り、`createTokenService` → `createAuthService`
  → `createApp` の順に依存を注入する。`createApp`（`src/server/app.ts`）はこれらのインターフェースにしか依存しないため、
  テスト（`tests/server/controllers/auth.test.ts` など）は実 DB なしでインメモリの fake リポジトリ（`tests/server/fakes.ts`）を渡して supertest で叩く。
- **層の依存方向**: controllers → services → repositories。services は Prisma ではなく
  `src/server/repositories/types.ts` のインターフェース（`UserRepository` / `RefreshTokenRepository`）に依存するので、
  実装は `src/server/repositories/prisma-repositories.ts` に閉じ込められている。
- **リフレッシュトークンのローテーション**: `auth-service.ts` がトークンファミリー（`familyId`）ごとに1本だけ有効なトークンを持たせる。
  リフレッシュのたびに古いトークンを失効させ新しいトークンを発行する（rotate）。失効済みトークンが再送されてきたら、
  「ローテーション直後で正当な同時リクエスト（409 `REFRESH_RACE`）」か「盗用（ファミリー全体を失効させ 401）」かを
  `reuseGraceSec` の猶予時間で判定する。アクセストークンは短命の JWT（HS256、`jose`）、リフレッシュトークンは
  ランダム値を sha256 でハッシュして DB 保存（JWT ではない＝鍵変更の影響を受けない）。
- **クライアント側トークン管理**: `src/services/auth/api-client.ts` がアクセストークン失効時の自動リフレッシュと
  401 時の1回だけの再試行を行う。`auth-client.ts` は複数タブが同じリフレッシュ Cookie を共有することで起きる
  409 `REFRESH_RACE` を指数バックオフなしの固定回数リトライで吸収する。並行リフレッシュは `inFlightRefresh` で
  1本化し、トークンローテーションを誤って多重に起動させない。
- **エラーの伝搬**: service/controller は `AppError`（`src/server/http/errors.ts`）を throw するだけでよい。
  `app.ts` に登録された `errorHandler`（`response.ts`）が `AppError` → 対応する HTTP ステータス + `ERROR_CODES`、
  それ以外の例外 → 500 `INTERNAL_ERROR` に変換し、内部メッセージ（SQL・スタックトレース）を外に漏らさない。
- **レート制限はインメモリ**: `src/server/middleware/rate-limit.ts` はプロセス内メモリで IP ごとにカウントする
  （複数インスタンスでは実効上限が台数倍になる。詳細は `docs/operations/auth.md`）。対象は login / refresh のみ。
- `src/bank-account.ts`・`src/models/user-profile.ts`・`src/components/profile-page/` は認証 API とは無関係の
  TDD 練習用/UI デモ用コード（`presentation/` のスライドに対応）。認証まわりの実装パターンの参考にはしない。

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
- CI（`.github/workflows/ci.yml`）は2ジョブ: `pre-commit`（pre-commit-hooks + shellcheck を全ファイルに実行）と
  `build-and-test`（format:check → typecheck → build → test:coverage → `npm audit --audit-level=high`）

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
