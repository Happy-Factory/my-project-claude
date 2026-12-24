---
name: pr-checklist
description: PR を作成する前に確認すべきチェック項目を表示する
disable-model-invocation: true
---

PR を作成する前に以下を確認します。

- 整形チェックが通っている (`npm run format:check`)
- ESLint が通っている (`npm run lint`)
- 型エラーがない (`npm run typecheck`)
- テストが通っている (`npm test`)
  - まとめて実行: `npm run format:check && npm run lint && npm run typecheck && npm test`
- API の振る舞い（ステータス、エラーコード、Cookie、環境変数）を変えたら `docs/` も更新した
- 関連 Issue 番号を PR description に書いた
- スクリーンショットや動画を添付した（UI 変更時）
