---
name: new-branch
description: 機能説明から命名規約に沿ったブランチ名を提案する
disable-model-invocation: true
argument-hint: [機能の説明 または Issue 番号]
---

実装したい機能: $ARGUMENTS

## ブランチ命名規約（CLAUDE.md の Git Workflow に合わせる）

- `feature/issue-<番号>`: Issue に紐づく作業（`#12` や `issue 12` のように番号が含まれる場合は、種類に関係なくこれを使う）
- `feature/<kebab-case-summary>`: 新機能
- `fix/<kebab-case-summary>`: バグ修正
- `chore/<kebab-case-summary>`: 設定・依存・ドキュメント・スキルなどの更新
- `exp/<kebab-case-summary>`: 試行・実験（main に入れるかまだ決めていないもの）

上の5種類以外の接頭辞（`docs/` など）は使わない。

## タスク

1. Issue 番号が含まれていれば `feature/issue-<番号>` に決める
2. そうでなければ、機能説明から最も近い種類を選び、summary を英語の kebab-case で5語以内にまとめる（例: `add-oauth-login`）
3. 提案ブランチ名と、main から作るコマンド `git switch -c <ブランチ名> main` を出力する
4. 実際のブランチ作成はユーザーが実行する
