# 認証 API リファレンス

JWT 認証 API（`/api/v1/auth/*` と `GET /api/v1/me`）のリファレンス。記述はすべてコードから確認した。
レスポンスの型と `ERROR_CODES` の正本は [`src/api/contract.ts`](../../src/api/contract.ts)。

運用（環境変数、レート制限、DB）は [運用ガイド](../operations/auth.md) を参照。

## 概要

2 種類のトークンを使う。

| | アクセストークン | リフレッシュトークン |
| --- | --- | --- |
| 形式 | HS256 署名の JWT（ステートレス） | 32 バイトの乱数を base64url にした不透明な文字列 |
| 運び方 | `Authorization: Bearer <token>` ヘッダ | httpOnly Cookie `refresh_token`（レスポンスボディには出さない） |
| 有効期限 | `ACCESS_TOKEN_TTL_SEC`（デフォルト 900 秒 = 15 分） | `REFRESH_TOKEN_TTL_SEC`（デフォルト 2592000 秒 = 30 日） |
| サーバ側の保存 | しない | `RefreshToken` テーブルに sha256 ハッシュのみ |
| 失効 | 期限まで失効できない | 行の `revokedAt` で個別に失効できる |

WHY:

- アクセストークンは DB を引かずに検証できる代わりに、期限前に失効できない。だから寿命を短くし、
  ログイン状態はリフレッシュ Cookie で保つ（`src/server/config.ts`）。
- リフレッシュトークンは 256 ビットの乱数なので推測できない。bcrypt ではなく高速な sha256 で
  保存すれば十分で、DB が漏れても使えるトークンは出てこない（`token-service.ts`、`schema.prisma`）。
- Cookie を httpOnly にするのは、XSS からリフレッシュトークンを読めなくするため。

アクセストークンの中身（`token-service.ts`）:

| 項目 | 値 |
| --- | --- |
| ヘッダ | `{ "alg": "HS256", "typ": "JWT" }` |
| `sub` | ユーザー ID |
| `iat` / `exp` | 発行時刻 / 発行時刻 + `ACCESS_TOKEN_TTL_SEC` |
| `jti` | 毎回ランダムな UUID（将来の denylist 用） |

検証では `algorithms: ['HS256']` に固定している。`alg=none` やアルゴリズム混同攻撃を防ぐため。

### シーケンス

Browser                                   API server                      DB
  |                                            |                           |
  |-- POST /api/v1/auth/login {email,pw} ----->|-- find user, bcrypt ----->|
  |                                            |-- insert RefreshToken --->|  (hash, new familyId)
  |<-- 200 {accessToken} + Set-Cookie RT1 -----|                           |
  |                                            |                           |
  |-- GET /api/v1/me  Authorization: Bearer AT>|-- verify JWT (no DB) ---- |
  |                                            |-- find user by sub ------>|
  |<-- 200 {id,email,createdAt} ---------------|                           |
  |                                            |                           |
  |   (AT expired)                             |                           |
  |-- POST /api/v1/auth/refresh  Cookie RT1 -->|-- revoke RT1, insert RT2 >|  (same family, one transaction)
  |<-- 200 {accessToken} + Set-Cookie RT2 -----|                           |
  |                                            |                           |
  |-- POST /api/v1/auth/logout  Cookie RT2 --->|-- revoke RT2 ------------>|
  |<-- 204 + Set-Cookie (Expires=1970, clear) -|                           |

## 共通レスポンス形式

`src/server/http/response.ts` の `ok()` と `fail()` が作る。

成功（`ok(data)`）:

```json
{
  "success": true,
  "data": { "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...", "tokenType": "Bearer", "expiresIn": 900 },
  "timestamp": "2026-12-14T09:00:00.000Z",
  "version": "1.0"
}
```

失敗（`fail(code, message, details?)`）:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request body is invalid",
    "details": { "email": ["Invalid email address"] }
  },
  "timestamp": "2026-12-14T09:00:00.000Z"
}
```

- `timestamp` はレスポンス生成時刻の ISO 8601 文字列。
- `version` は成功時のみで、固定値 `"1.0"`。
- `error.details` は `VALIDATION_ERROR` のときだけ付く。キーはフィールドのパス（ルートの問題は `_`）、
  値はメッセージの配列。メッセージ文言は Zod が生成するもので、契約には含まれない。
- `AppError` 以外の例外は 500 `INTERNAL_ERROR` / `"Something went wrong"` になり、内部メッセージは
  返さない（サーバログには `[DEBUG]` 付きで出る）。
- 204 はボディなし。

### 全エンドポイント共通で起こりうるエラー

アプリ全体に `express.json({ limit: '10kb' })` がかかっているため、`Content-Type: application/json` の
ボディを送ると、どのエンドポイントでも次のエラーになりうる（ルートに届く前に返る）。

| status | code | いつ |
| --- | --- | --- |
| 400 | `INVALID_JSON` | ボディが JSON として読めない |
| 413 | `PAYLOAD_TOO_LARGE` | ボディが 10kb を超える |
| 415（ほか body-parser の 4xx） | `UNSUPPORTED_BODY` | 未対応の `Content-Encoding` や charset など |
| 404 | `NOT_FOUND` | ルートがない（メソッド違いも含む。405 は返さない） |
| 500 | `INTERNAL_ERROR` | 想定外の例外（DB 障害など） |

`Content-Type` が JSON でないボディは読まれず、空オブジェクトとして検証される。

## エンドポイント

### POST /api/v1/auth/login

メールアドレスとパスワードでログインし、アクセストークンとリフレッシュ Cookie を発行する。

リクエスト:

| 項目 | 内容 |
| --- | --- |
| ヘッダ | `Content-Type: application/json` |
| Cookie | 不要 |
| ボディ | `{ "email": string, "password": string }` |

| フィールド | 検証（`auth-controller.ts` の `loginSchema`） |
| --- | --- |
| `email` | Zod の `z.email()`、最大 254 文字。検証後に小文字へ変換する |
| `password` | 1〜1024 文字。上限は巨大なパスワードを bcrypt に食わせないため |

メールアドレスは小文字に変換してから検索するので、`Alice@Example.com` でも `alice@example.com` でも同じユーザーになる。
DB には小文字のアドレスしか保存できない（CHECK 制約 `User_email_lowercase`）。

WHY: 大文字小文字の違いだけでログインに失敗させないため。DB 側でも制約をかけるのは、API を通らない
経路（今後の登録処理や手作業の INSERT）で大文字を含むアドレスが保存されると、そのユーザーが二度と
ログインできなくなるため。

```bash
curl -i -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","password":"secret"}'
```

成功: `200`。ボディは `SessionData`、同時に `refresh_token` Cookie を設定する（新しい family）。

```json
{
  "success": true,
  "data": { "accessToken": "eyJ...", "tokenType": "Bearer", "expiresIn": 900 },
  "timestamp": "2026-12-14T09:00:00.000Z",
  "version": "1.0"
}
```

`expiresIn` は設定値 `ACCESS_TOKEN_TTL_SEC`（秒）。

エラー:

| status | code | いつ |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | `email` / `password` が検証に通らない（`details` 付き） |
| 401 | `INVALID_CREDENTIALS` | メールが未登録、またはパスワード不一致。どちらも同じ応答 |
| 429 | `RATE_LIMITED` | ログイン用のレート制限を超えた、またはそのアカウントへのログイン失敗が上限に達した（どちらも `Retry-After` 付き） |
| 400 / 413 / 415 | 共通エラー参照 | ボディを読めない |
| 500 | `INTERNAL_ERROR` | 想定外の例外 |

WHY: 未登録メールでもダミーのハッシュと bcrypt 比較を実行する。応答時間とメッセージから
登録済みメールを推測させないため（`auth-service.ts` の `DUMMY_PASSWORD_HASH`）。

レート制限: あり（クライアント IP ごと、ログイン専用の枠）。失敗したリクエストも成功したリクエストも数える。

アカウント単位の制限: あり。同じメールアドレス（小文字化した後の値）へのログイン失敗が 15 分以内に 5 回に達すると、
窓が終わるまで正しいパスワードでも 429 を返す。ログインに成功すると失敗回数はリセットされる。
詳細は [運用ガイド](../operations/auth.md#アカウント単位のログイン失敗制限) を参照。

WHY 未登録のメールアドレスも同じようにロックするのか: 登録済みのアドレスだけをロックすると、429 が返るかどうかで
登録の有無がわかってしまうため。

### POST /api/v1/auth/refresh

リフレッシュ Cookie を使ってアクセストークンを再発行し、リフレッシュトークンをローテーションする。

リクエスト:

| 項目 | 内容 |
| --- | --- |
| ヘッダ | 不要（`Authorization` は見ない） |
| Cookie | `refresh_token`（必須。ブラウザは `credentials: 'include'` で送る） |
| ボディ | なし |

成功: `200`。ボディは login と同じ `SessionData`。新しい `refresh_token` Cookie を設定する
（同じ family の新トークン）。提示されたトークンは失効する。

エラー:

| status | code | いつ | Cookie |
| --- | --- | --- | --- |
| 401 | `INVALID_REFRESH_TOKEN` | Cookie がない / DB に該当ハッシュがない / 期限切れ / 失効済みトークンの再利用（後述。family ごと失効させる） | 削除 |
| 409 | `REFRESH_RACE` | 別のリクエスト（別タブ）が直前にこのトークンをローテーションした（後述） | 残す |
| 429 | `RATE_LIMITED` | リフレッシュ用のレート制限を超えた（`Retry-After` 付き） | 残す（制限はハンドラより前で返る） |
| 500 | `INTERNAL_ERROR` | 想定外の例外（DB 障害など） | 残す |

Cookie を消すのは、サーバーがセッションを拒否した 401 のときだけ。

WHY 401 で消すのか: 使えない Cookie を残すと、クライアントがリフレッシュを繰り返してしまう。
409 で消さないのは、ブラウザがすでに別タブの新しい Cookie を同じ名前で持っているから。消すと
その新しい Cookie まで消える。500 で消さないのは、セッション自体は有効かもしれないから。消すと
DB 障害などの一時的な問題が、強制的な再ログインに変わってしまう（クライアントも 5xx ではトークンを保持する）。

レート制限: あり（クライアント IP ごと、ログインとは別の枠）。

### POST /api/v1/auth/logout

提示されたリフレッシュトークンを失効させ、Cookie を削除する。

リクエスト:

| 項目 | 内容 |
| --- | --- |
| ヘッダ | 不要 |
| Cookie | `refresh_token`（任意） |
| ボディ | なし |

成功: 常に `204`（ボディなし）。Cookie を削除する。

- Cookie がない、DB にない、すでに失効済み、のどれでもエラーにせず 204 を返す。
- 失効させるのは提示されたトークン 1 行だけ。family の他のトークンや他の端末のセッションには触れない。
- アクセストークンは失効しない（ステートレスなので `exp` までは有効のまま）。

エラー: 共通エラー（ボディを読めない場合、500）のみ。

レート制限: なし。

### GET /api/v1/me

アクセストークンのユーザーを返す。

リクエスト:

| 項目 | 内容 |
| --- | --- |
| ヘッダ | `Authorization: Bearer <accessToken>`（スキーム名は大文字小文字を区別しない） |
| Cookie | 不要 |

```bash
curl http://localhost:3000/api/v1/me -H 'Authorization: Bearer eyJ...'
```

成功: `200`。ボディは `MeData`。`passwordHash` は返さない。

```json
{
  "success": true,
  "data": { "id": "6f1c...-uuid", "email": "user@example.com", "createdAt": "2026-11-26T00:00:00.000Z" },
  "timestamp": "2026-12-14T09:00:00.000Z",
  "version": "1.0"
}
```

エラー:

| status | code | いつ |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` | `Authorization` ヘッダがない、または `Bearer <token>` の形でない |
| 401 | `INVALID_TOKEN` | 署名不正、期限切れ、HS256 以外、`sub` がない/空 |
| 401 | `UNAUTHORIZED` | トークンは有効だが、ユーザーが削除されている（`User no longer exists`） |
| 500 | `INTERNAL_ERROR` | 想定外の例外 |

レート制限: なし。

## リフレッシュトークンのローテーション

### ローテーションと family

- login のたびに新しい `familyId`（UUID）を作る。1 回のログインから続くトークンの連鎖が 1 つの family になる。
- refresh が成功すると、提示されたトークンに `revokedAt` を入れ、同じ family で新しいトークンを作る。
  この 2 つは 1 トランザクションで実行する（`prisma-repositories.ts` の `rotate`）。
- 失効は `revokedAt IS NULL` を条件にした UPDATE なので、同じトークンで同時に 2 つ refresh が来ても
  勝つのは 1 つだけ。負けた側は `REFRESH_RACE`（409）になる。
- family は端末（セッション）ごとに分かれる。ある family を失効させても他の端末には影響しない。

### 再利用検知

`auth-service.ts` の `refresh()` の判定順:

```
Cookie なし / ハッシュが DB にない        -> 401 INVALID_REFRESH_TOKEN
revokedAt あり:
  失効から 10 秒未満 かつ family に有効なトークンがある -> 409 REFRESH_RACE（何も発行しない）
  それ以外                                 -> family 全体を失効 -> 401 INVALID_REFRESH_TOKEN
expiresAt <= 現在                          -> 401 INVALID_REFRESH_TOKEN
ローテーション（同時更新で負けた場合）     -> 409 REFRESH_RACE
成功                                       -> 200 + 新しい Cookie
```

- 「family に有効なトークンがある」は `revokedAt IS NULL` かつ `expiresAt > 現在` の行が 1 つ以上あること。
- 猶予は `reuseGraceSec`（デフォルト 10 秒、`DEFAULT_REUSE_GRACE_SEC`）。比較は `<` なので、ちょうど 10 秒は猶予外。
  この値は環境変数では変えられない（`index.ts` から渡していない）。
- WHY family ごと失効させるのか: ローテーション済みのトークンが戻ってくるのは、コピーされたということ。
  正規ユーザーと盗んだ側を区別できないので、連鎖全体を止めて両方に再ログインさせる。
- ログアウト直後のトークンは、family に有効なトークンが残っていないので 10 秒以内でも 409 ではなく 401。
- 失効判定は期限切れ判定より先に行う。期限切れでも失効済みのトークンを再提示すると、family 失効の対象になる。

### 複数タブの競合（409 REFRESH_RACE）

複数のタブは同じ Cookie を共有している。2 つのタブがほぼ同時に同じトークンで refresh すると、
片方が勝ってローテーションし、もう片方は失効済みトークンを提示することになる。これを盗難扱いして
family を失効させると、ユーザーがログアウトされてしまう。

そのため、ローテーションから 10 秒未満で、family にまだ有効なトークンがある場合は次のようにする:

- 409 `REFRESH_RACE` を返す。
- トークンは何も発行しない。猶予内に盗んだトークンを使っても得るものはない。
- Cookie は消さない。ブラウザは勝った側のタブが受け取った新しい Cookie をすでに持っている。
- クライアントは少し待ってから再試行する（[クライアントの動作](#クライアントの動作) を参照）。

WHY 409 で 401 ではないのか: セッションは生きているので、クライアントがサインアウト扱いしないようにするため。

## Cookie 仕様

`auth-controller.ts` の `REFRESH_COOKIE` / `COOKIE_BASE`。

| 属性 | 値 | 理由 |
| --- | --- | --- |
| 名前 | `refresh_token` | |
| HttpOnly | あり | XSS から読めないようにする |
| Secure | あり | HTTPS でのみ送る |
| SameSite | `Strict` | クロスサイトのリクエストには付けない |
| Path | `/api/v1/auth` | `/auth/*` にだけ送り、他の API には送らない |
| Max-Age | `REFRESH_TOKEN_TTL_SEC`（秒） | 設定時のみ。DB の `expiresAt` と同じ長さ |

いつ設定・削除されるか:

| 状況 | Cookie |
| --- | --- |
| login 200 | 設定（新しい family） |
| login 400 / 401 / 429 | 触らない |
| refresh 200 | 設定（ローテーション後の新トークン） |
| refresh 401 | 削除 |
| refresh 409 `REFRESH_RACE`、500 | **削除しない** |
| refresh 429、ボディ読み取りエラー（400/413/415） | 触らない（ハンドラに届く前に返る） |
| logout 204 | 削除 |

削除は同じ属性（Path 含む）で `Set-Cookie` を送り、期限を過去にする。Path が違うとブラウザが別の Cookie と
みなして削除しないため。

```
Set-Cookie: refresh_token=; Path=/api/v1/auth; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Strict
```

## エラーコード一覧

`ERROR_CODES`（`src/api/contract.ts`）。クライアントはこの値で分岐するので、名前は変えない。

| code | status | 発生箇所 | クライアントの対応 |
| --- | --- | --- | --- |
| `VALIDATION_ERROR` | 400 | login（`parseBody`） | `details` を入力欄に表示して修正させる |
| `INVALID_JSON` | 400 | 全ルート（`express.json`、`errorHandler`） | リクエストの組み立てを直す（バグ） |
| `PAYLOAD_TOO_LARGE` | 413 | 全ルート（10kb 超） | 入力を短くする |
| `UNSUPPORTED_BODY` | 415 ほか body-parser の 4xx | 全ルート（未対応のエンコーディング・charset など） | リクエストの組み立てを直す（バグ） |
| `INVALID_CREDENTIALS` | 401 | login | 「メールアドレスまたはパスワードが違います」と表示する |
| `INVALID_REFRESH_TOKEN` | 401 | refresh | サインアウト扱いにし、ログイン画面へ |
| `INVALID_TOKEN` | 401 | `requireAuth`（`GET /me`） | refresh して 1 回だけ再送する。それでも 401 ならサインアウト |
| `UNAUTHORIZED` | 401 | `requireAuth`（ヘッダなし・形式違い）、`GET /me`（ユーザー削除済み） | refresh して 1 回だけ再送する。それでも 401 ならサインアウト |
| `REFRESH_RACE` | 409 | refresh | 少し待って refresh を再試行する。サインアウトしない |
| `RATE_LIMITED` | 429 | login、refresh（レート制限）、login（アカウント単位の失敗制限） | `Retry-After` 秒待つ。サインアウトしない |
| `NOT_FOUND` | 404 | 未定義のルート（`notFoundHandler`） | 呼び出し先を直す（バグ） |
| `INTERNAL_ERROR` | 500 | 全ルート（想定外の例外） | 一時的な障害として扱い、後で再試行する |

### クライアント専用のコード

`CLIENT_ERROR_CODES`（`src/services/auth/auth-client.ts`）。サーバは返さない。サーバが使えるエラーを
返さなかったときに、クライアントが `AuthRequestError.code` に入れる。

| code | いつ |
| --- | --- |
| `UNKNOWN_ERROR` | エラーレスポンスのボディに文字列の `error.code` がない（例: プロキシが返す HTML の 502/504） |
| `MALFORMED_RESPONSE` | login が 2xx なのに `data.accessToken` が空または文字列でない |

`AuthRequestError.code` は `string` 型。新しいサーバが知らないコードを返しても捨てずにそのまま渡す。

## クライアントの動作

`src/services/auth/` の動作。

| 部品 | 役割 |
| --- | --- |
| `auth-client.ts` | login / refresh / logout の呼び出し。すべて `credentials: 'include'`（Cookie が `/api/v1/auth` 限定のため） |
| `api-client.ts` | API 呼び出しにアクセストークンを付け、期限切れから自動で回復する |
| `token-store.ts` | アクセストークンの保存。`get()` は期限切れ・壊れたトークンを消して `null` を返す |
| `memory-storage.ts` | `token-store` に渡すメモリ上のストレージ |
| `jwt.ts` | 署名を検証せずに `exp` を読む（UI 判断用。アクセス制御には使わない） |

### アクセストークンの保管

`createMemoryStorage()` を `createTokenStore({ storage })` に渡すと、アクセストークンはメモリにだけ置かれる。
XSS がストレージから読み戻せないようにするためで、リロードで消えても httpOnly の refresh Cookie で復元できる。

注意: `createTokenStore` は `storage` を省略すると `window.localStorage` を使う。この版の `src/` には
これらを組み立てるコードがないので、メモリ保管にするには呼び出し側で `createMemoryStorage()` を渡す必要がある。
期限切れ直前のトークンを送らないように、`leewaySec` も指定する（`api-client.ts` のコメント）。

```ts
const tokenStore = createTokenStore({ storage: createMemoryStorage(), leewaySec: 30 });
const authClient = createAuthClient({ tokenStore });
const api = createApiClient({ tokenStore, authClient });
const res = await api.request('/me');
```

（`leewaySec: 30` は例。コードに推奨値はない。）

### single-flight refresh

`api-client.ts` は実行中の refresh を 1 つだけ持ち、同時に必要になった呼び出しはその Promise を共有する。
WHY: リフレッシュトークンはローテーションするので、並行して refresh すると再利用検知に引っかかる。

`request()` の流れ:

```
token = tokenStore.get()          // leeway 内なら null（ただし保存先には残す）
token が null -> refresh（single-flight）してから送る
               refresh が失敗したら tokenStore.getUnexpired()（leeway を無視して、本当に期限切れでなければ返す）
               それも null なら Authorization なしで送る
送信
401 かつ まだ refresh していない -> refresh して 1 回だけ再送（refresh 失敗なら最初の 401 を返す）
それ以外 -> そのまま返す
```

2 回目の 401 は再試行しない。トークンが古いのではなく、本当に権限がないため。

WHY `getUnexpired()` に戻るのか: leeway 内のトークンは早めに refresh するが、その refresh が 429 や 5xx で
失敗しても、トークン自体はまだ数十秒有効。トークンなしで送れば確実に 401 になるので、まだ有効なトークンで送る。
refresh が 401（セッション拒否）だった場合は、auth client が保存先を空にしているので、トークンなしで送る。

### refresh の結果とトークンの扱い

| refresh の結果 | 戻り値 | 保存済みトークン |
| --- | --- | --- |
| 200 で `accessToken` あり | 新トークン | 保存し直す |
| 409 `REFRESH_RACE` | 300ms 待って再試行（最大 2 回、計 3 回） | — |
| 3 回とも 409 `REFRESH_RACE` | `null` | **保持**（競合でありセッション拒否ではない） |
| 401 | `null` | **削除**（セッションが失われた唯一のケース） |
| 429、5xx、その他 | `null` | 保持 |
| ネットワークエラー（fetch が throw） | `null` | 保持（オフラインはサインアウトではない） |

WHY 401 だけでサインアウトするのか: 429 や障害は一時的。そこでサインアウトさせると、短いサーバ障害が
強制再ログインに変わってしまう。

### login / logout

- login: 失敗時は `AuthRequestError(status, code, message)` を投げる。成功時はトークンを保存して返す。
- logout: リクエストの成否にかかわらず、ローカルのトークンを必ず削除する。ユーザーが明示的に求めた操作のため。
