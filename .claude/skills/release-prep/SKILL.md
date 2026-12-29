---
name: release-prep
description: バージョンバンプと CHANGELOG エントリを生成する
disable-model-invocation: true
context: fork
agent: general-purpose
argument-hint: [version（例: 0.2.0）]
allowed-tools: Read Edit Write Bash(git log *) Bash(git tag --list *) Bash(git describe --tags *) Bash(git branch --show-current) Bash(npm version *)
---

リリースバージョン: $ARGUMENTS

## 開始前チェック

- バージョンが `x.y.z` 形式（先頭に `v` を付けない。例: `0.2.0`）でなければ、何も変更せずに理由を返して終了する
- `package.json` の現在の `version` より大きくなければ、何も変更せずに終了する
- `git branch --show-current` が `main` なら、何も変更せずに終了する（main への直接コミットは禁止のため、作業ブランチで実行してもらう）

## タスク

1. 対象のコミットを取得する（マージコミットは除く）
   - タグがあれば: `git describe --tags --abbrev=0` で直近のタグを求め、`git log <タグ>..HEAD --no-merges --oneline`
   - タグが1つもなければ: `git log --no-merges --oneline` で全履歴を対象にする
2. Conventional Commits の type で分類する
   - `feat` → Added
   - `fix` → Fixed
   - `refactor` / `perf` → Changed
   - `docs` → Documentation
   - `chore` / `test` / `ci` → CHANGELOG には載せない（件数だけ報告する）
   - type の無いコミットは分類せず、報告に一覧で出す
3. `CHANGELOG.md` を更新する
   - ファイルが無ければ、先頭に `# Changelog` を置いて新しく作る
   - 既存のエントリより上（`# Changelog` の直後）に、次の形式で追記する。項目が0件の見出しは書かない

   ```
   ## [x.y.z] - YYYY-MM-DD

   ### Added
   - <subject>（<短いコミット ID>）
   ### Changed
   ### Fixed
   ### Documentation
   ```

4. `npm version <x.y.z> --no-git-tag-version --ignore-scripts` でバージョンを上げる。`package.json` と `package-lock.json` の両方が更新される。コミットもタグも作らない
5. 変更したファイルの一覧と、CHANGELOG に追記した内容を報告する。報告は日本語で書く

## やらないこと

- `git commit` / `git tag <名前>` / `git push` は実行しない。コミットとタグ付けはユーザーが行う
