---
name: tdd-typescript
description: TypeScript プロジェクトでの TDD サイクル（Jest）
disable-model-invocation: true
argument-hint: [機能の説明]
allowed-tools: Read Edit Write Grep Glob Bash(npm test *) Bash(npm run typecheck) Bash(npm run lint)
---

実装したい機能: $ARGUMENTS

TDD サイクルに従い、TypeScript / Jest 前提で進めます。

## Phase 1: Red

- テストは `tests/` 配下に、`src/` と同じパス構成で `*.test.ts`（React は `*.test.tsx`）として作成する
  - 例: `src/calculator.ts` → `tests/calculator.test.ts`、`src/server/services/foo.ts` → `tests/server/services/foo.test.ts`
- `describe` ブロックで仕様を、`it` で個別ケースを記述（Jest のグローバルをそのまま使う）
- `npm test -- <test-file>` で対象テストだけ実行し、失敗メッセージを確認

## Phase 2: Green

- 対象テストを通す最小実装のみ書く
- `npm run typecheck` で型エラーがないことを確認
- `npm test` で全テストが通ることを確認

## Phase 3: Refactor

- 共通化できる箇所をユーティリティ関数に抽出
- `any` を排除、`unknown` から型ガードで絞る
- リファクタ後に `npm test` と `npm run lint` を再実行し Green 維持

## 注意

- テスト環境は jsdom。DOM を使わないテストもそのまま動く
- 実 DB が必要なテストは `*.db.test.ts` とし、`tests/server/db-test-client.ts` の `describeDb` を使う（`DATABASE_URL` 未設定時はスキップされる）
- 各フェーズの最後にテスト結果を報告し、ユーザーから「次へ」と指示がない限り次のフェーズに進まない
