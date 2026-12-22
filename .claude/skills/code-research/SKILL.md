---
name: code-research
description: コードベースの特定トピックを徹底的に調査する
context: fork
agent: Explore
argument-hint: [調査トピック]
---

調査トピック: 「$ARGUMENTS」

トピックが空の場合は調査を始めず、「調査トピックを指定してください（例: `/code-research 認証フロー`）」とだけ答えてください。

上記のトピックについて徹底的に調査してください。

1. Glob と Grep で関連ファイルを検索する
2. 該当コードを読み、呼び出し元・依存関係・使用パターンを把握する
3. 調査結果をファイルパス参照付きでまとめる
