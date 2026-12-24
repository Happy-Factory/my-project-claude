# 認証 API の運用ガイド

認証 API サーバ（Express 5 + Prisma + PostgreSQL）の起動、設定、デプロイ。
API の仕様は [認証 API リファレンス](../api/auth.md) を参照。

## 環境変数

`src/server/config.ts` の `loadConfig()` が起動時に検証する。不正な値があると、問題をまとめて
`ConfigError` に載せてプロセスを終了する（終了コード 1）。メッセージには変数名だけを出し、値は出さない（秘密情報のため）。

| 変数 | 必須 | デフォルト | 検証 | 意味 |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | 必須 | — | 空でない文字列 | PostgreSQL の接続文字列 |
| `JWT_SECRET` | 必須 | — | UTF-8 で 32 バイト以上 | アクセストークン（HS256）の署名鍵 |
| `ACCESS_TOKEN_TTL_SEC` | 任意 | `900`（15 分） | 正の整数 | アクセストークンの有効期間（秒）。`expiresIn` にも使う |
| `REFRESH_TOKEN_TTL_SEC` | 任意 | `2592000`（30 日） | 正の整数 | リフレッシュトークンの有効期間（秒）。Cookie の `Max-Age` と DB の `expiresAt` |
| `PORT` | 任意 | `3000` | 1〜65535 の整数 | 待ち受けポート |
| `AUTH_RATE_LIMIT_PER_HOUR` | 任意 | `100` | 正の整数 | login / refresh それぞれの、IP ごと 1 時間あたりの上限 |
| `TRUST_PROXY` | 任意 | 未設定（= `false`） | 下記 | Express の `trust proxy` |

`.env.example` を `.env` にコピーして使う。`npm run dev:server` / `start:server` は `--env-file-if-exists=.env`
で読み込む。`.env` は git 管理外。

### JWT_SECRET の生成

`.env.example` と同じコマンドで生成する（48 バイトの乱数を base64url にする）。

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

WHY 32 バイト以上か: HS256 の強度は鍵で決まり、RFC 7518 §3.2 が 256 ビット以上を求めているため。
長さは文字数ではなくバイト数で数える。

鍵を変えると、発行済みのアクセストークンはすべて `INVALID_TOKEN` になる。リフレッシュトークンは
JWT ではないので影響を受けず、クライアントは refresh で回復する。

## TRUST_PROXY

レート制限のキーは `req.ip`。リバースプロキシ（ロードバランサ、nginx など）の後ろで `TRUST_PROXY` を
設定しないと、`req.ip` はプロキシの IP になる。すると全クライアントが 1 つの IP として数えられ、
1 時間に合計 100 回のログインで全員が 429 になる。

`config.ts` の `parseTrustProxy` による解釈:

| 値 | Express に渡る値 | 意味 |
| --- | --- | --- |
| 未設定、空文字、`false` | `false` | プロキシを信頼しない（直接公開する場合） |
| `true` | `true` | `X-Forwarded-For` の左端を信頼する。クライアントが偽装できるので、直接公開時は使わない |
| 数字のみ（例: `1`） | 数値 | 信頼するプロキシのホップ数。プロキシ 1 段なら `1` |
| それ以外（例: `loopback`, `10.0.0.0/8`） | 文字列のまま | 信頼するアドレス・サブネット（カンマ区切り）。Express の書式に従う |

注意: 判定は大文字小文字を区別する。`TRUE` はアドレスとして扱われ、Express が
`invalid IP address: TRUE` を投げて起動に失敗する。

## レート制限

`src/server/middleware/rate-limit.ts`。対象は `POST /api/v1/auth/login` と `POST /api/v1/auth/refresh` のみ。
`logout` と `GET /me` には制限がない。

| 項目 | 内容 |
| --- | --- |
| キー | クライアント IP（`req.ip`。取れなければ `'unknown'`） |
| 枠 | ルートごとに別。login と refresh は別の予算 |
| 上限 | `AUTH_RATE_LIMIT_PER_HOUR`（デフォルト 100） |
| 窓 | 固定窓 1 時間（3600 秒）。窓は IP ごとに、その IP の最初のリクエストから始まる |
| 数え方 | 成功・失敗にかかわらず、ルートに届いたリクエストをすべて数える |
| 超過時 | 429 `RATE_LIMITED` と `Retry-After`（窓が終わるまでの秒数、切り上げ） |
| 保存先 | プロセスのメモリ |

WHY login と refresh を分けるのか: 頻繁に refresh するページが、ログインの予算を食わないようにするため。

### アカウント単位のログイン失敗制限

`src/server/services/login-throttle.ts`（`auth-service.ts` の `login` から呼ぶ）。IP 単位の制限とは別に、
`POST /api/v1/auth/login` に対してだけ働く。

| 項目 | 内容 |
| --- | --- |
| キー | メールアドレス（コントローラーで小文字化した後の値）。未登録のアドレスも同じように数える |
| 上限 | 失敗 5 回。5 回失敗した後の試行を拒否する |
| 窓 | 固定窓 15 分（900 秒）。窓はそのアカウントで最初に失敗したときから始まる |
| 数え方 | パスワード不一致と未登録メールだけを数える。ログインに成功すると回数をリセットする |
| ロック中 | パスワードを照合せずに 429 `RATE_LIMITED` と `Retry-After`（窓が終わるまでの秒数、切り上げ）を返す |
| 保存先 | プロセスのメモリ（エントリが 10,000 件に達したときに期限切れのものを掃除する） |

上限と窓は `createAuthService` の `loginThrottle` で変えられる。環境変数はない。

WHY IP 単位だけでは足りないのか: 多数の IP から少しずつ試す総当たり（パスワードスプレー、ボットネット）は
IP ごとの上限に引っかからないため。

注意: 第三者がわざと失敗を重ねると、本人も最大 15 分ログインできなくなる。上限を小さくしすぎないこと。
IP 単位の制限と同じく、複数インスタンスでは実効上限が台数倍になり、再起動で回数はリセットされる。

### 複数インスタンスでの注意

カウンタは各プロセスのメモリにある。インスタンスを N 台並べると各台が別々に数えるので、実効的な上限は
最大で N 倍になる。再起動するとカウンタはリセットされる。厳密に制限するには、Redis などの共有ストアに
移す必要がある（未実装）。

メモリ上のエントリは、件数が 10,000 に達したときにだけ期限切れのものを掃除する。

## データベース

- PostgreSQL（`prisma/schema.prisma`）。Prisma の設定は `prisma.config.ts`。
- 生成クライアントの出力先は `src/server/generated/prisma`。`npm install` / `npm ci` の `postinstall` で
  `prisma generate` が走る。`prisma.config.ts` は `DATABASE_URL` が未設定でも失敗しないようにしてあり、
  DB のない CI でも `generate` できる。

### マイグレーション

```bash
npm run prisma:migrate   # = prisma migrate deploy
```

`prisma migrate dev` は使わない。最初のマイグレーション（`20261126000000_init_users_tasks`）は既存 DB に
合わせて後から作ったベースラインで、適用済みのものとチェックサムが一致しない。そのため `migrate dev` は
DB のリセットを提案してくる（コミット 73a324c のメッセージより）。

| マイグレーション | 内容 |
| --- | --- |
| `20261126000000_init_users_tasks` | `User`、`Task`（ベースライン） |
| `20261213000000_add_refresh_tokens` | `RefreshToken`（`tokenHash` に一意インデックス、`userId`・`familyId` にインデックス、`User` 削除でカスケード） |

### マイグレーション `20261214000000_lowercase_user_email`

既存の `User.email` を小文字に変換し、CHECK 制約 `User_email_lowercase` を追加する（#16）。
大文字小文字だけが違うアドレスが既に 2 つあると、一意制約に違反してマイグレーション全体がロールバックされる。
その場合は該当アカウントを手作業で統合または変更してから、もう一度 `npm run prisma:migrate` を実行する。

事前の確認:

```sql
SELECT lower(email), count(*) FROM "User" GROUP BY 1 HAVING count(*) > 1;
```

### 既知の課題: RefreshToken 行の掃除

失効済み・期限切れの `RefreshToken` 行を削除する処理はまだない。refresh とログインのたびに行が増え続ける。
再利用検知には失効済みの行が必要なので、消すなら少なくとも `expiresAt` を過ぎた行に限るのが安全。
定期ジョブなどの方針は未定。

## ローカル開発

```bash
cp .env.example .env       # DATABASE_URL と JWT_SECRET を埋める
npm install                # postinstall で prisma generate
npm run prisma:migrate
npm run dev:server         # API: tsx watch、http://localhost:3000（PORT で変更）
npm run dev                # フロント: Vite。/api を http://localhost:3000 にプロキシ
```

| スクリプト | 中身 |
| --- | --- |
| `dev` | `vite` |
| `dev:server` | `tsx watch --env-file-if-exists=.env src/server/index.ts` |
| `start:server` | `tsx --env-file-if-exists=.env src/server/index.ts` |
| `prisma:generate` | `prisma generate` |
| `prisma:migrate` | `prisma migrate deploy` |
| `test` / `typecheck` / `lint` / `format:check` | `jest` / `tsc --noEmit` / `eslint .` / `prettier --check ...` |

WHY Vite のプロキシを使うのか: フロントと API を同一オリジンにすると、`SameSite=Strict` の refresh Cookie が
本番と同じように送られる（`vite.config.ts`）。Vite のプロキシは `/api` だけなので、`dev:server` は別に起動する。
Vite のプロキシ先は `http://localhost:3000` 固定なので、`PORT` を変えた場合は `vite.config.ts` と合わない。

Cookie には `Secure` が付く。`http://localhost` は主要ブラウザで安全なコンテキストとして扱われるので
開発時も送られるが、`localhost` 以外のホスト名で HTTP 接続すると Cookie は保存されない。

サーバのログは `[DEBUG] <ISO 時刻> <関数名>: <メッセージ>` の形式で標準エラーに出る（`src/server/http/log.ts`）。
SIGINT / SIGTERM で接続を閉じてから Prisma を切断して終了する。
