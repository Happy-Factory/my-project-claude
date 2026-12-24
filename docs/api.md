# Order History API リファレンス

ユーザーの注文履歴を取得・登録する API（バージョン 1.0.0）。

> このページは [`openapi.yaml`](../openapi.yaml) から作成しています。内容が食い違う場合は `openapi.yaml` が正です。

## 目次

- [概要](#概要)
- [エンドポイント一覧](#エンドポイント一覧)
- エンドポイント
  - [注文履歴の一覧取得](#注文履歴の一覧取得)
  - [注文の登録](#注文の登録)
  - [注文の詳細取得](#注文の詳細取得)
- [エラーレスポンス](#エラーレスポンス)
- [スキーマ](#スキーマ)

## 概要

- **ベース URL**: `{scheme}://{host}`（ローカル開発は `https://localhost:3000`。ステージング・本番のホスト名は未確定）
- **認証**: `POST /api/v1/auth/login` で得たアクセストークン（HS256 JWT）を `Authorization: Bearer <token>` で送る。すべてのエンドポイントで必須。
- **認可**: 操作できるのは自分自身（JWT の `sub` と一致する `userId`）の注文だけ。本人以外の注文や存在しない ID には、どちらも 404（`NOT_FOUND`）を返す。403 にすると、その ID が存在することが外から分かってしまうため。管理者ロールはない。
- **レスポンス形式**: プロジェクト共通のエンベロープ（[`src/api/contract.ts`](../src/api/contract.ts) の `SuccessBody` / `ErrorBody`）。
  - 成功: `{ success: true, data, timestamp, version }`（[SuccessEnvelope](#successenvelope)）
  - エラー: `{ success: false, error: { code, message, details? }, timestamp }`（[ErrorBody](#errorbody)）
- **金額**: 通貨の最小単位の整数（JPY なら円）。浮動小数点の丸め誤差を避けるため。金額はすべてサーバーが計算し、クライアントからは受け取らない。
- **変更不可**: 注文は登録後に変更できない（PUT / DELETE は用意しない）。キャンセルなどの状態変更は、将来 `PATCH /api/v1/orders/{orderId}` で扱う。
- **回数制限**: 認証済みユーザーごとに 1 時間 1000 リクエスト。超えると 429 と `Retry-After` を返す。

## エンドポイント一覧

| Method | Path | 内容 |
| --- | --- | --- |
| GET | `/api/v1/users/{userId}/orders` | [注文履歴の一覧取得](#注文履歴の一覧取得) |
| POST | `/api/v1/users/{userId}/orders` | [注文の登録](#注文の登録) |
| GET | `/api/v1/orders/{orderId}` | [注文の詳細取得](#注文の詳細取得) |

---

### 注文履歴の一覧取得

```http
GET /api/v1/users/{userId}/orders
```

`operationId`: `listUserOrders`

指定ユーザーの注文履歴を新しい順（`orderedAt` 降順、同時刻は `id` 降順）で返す。

ページングはカーソル方式。次のページは、レスポンスの `nextCursor` を `cursor` に渡して取得する。`hasMore` が `false` なら最後のページ。新しい注文が増えても、ページ間で重複や抜けが出ない。

#### パラメータ

| 名前 | 場所 | 型 | 必須 | 説明 |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | 必須 | ユーザー ID。認証ユーザー自身の ID のみ許可（それ以外は 404） |
| `cursor` | query | string | 任意 | 前のレスポンスの `nextCursor`。省略すると先頭ページ。`^[A-Za-z0-9_-]+$`、最大 512 文字。中身は `(orderedAt, id)` を base64url にした文字列だが、クライアントは解釈しないこと。不正な値は 400 |
| `limit` | query | integer | 任意 | 1 ページあたりの件数。1〜100、既定 20 |
| `status` | query | [OrderStatus](#orderstatus) | 任意 | 注文ステータスで絞り込む |
| `from` | query | string (date-time) | 任意 | この日時以降（含む）に注文されたものに絞り込む（ISO 8601） |
| `to` | query | string (date-time) | 任意 | この日時より前（含まない）に注文されたものに絞り込む（ISO 8601） |

#### リクエストボディ

なし。

#### レスポンス

| ステータス | 内容 | 本文 |
| --- | --- | --- |
| 200 | 注文履歴の一覧 | [SuccessEnvelope](#successenvelope)（`data` は [OrderList](#orderlist)） |
| 400 | 入力値が不正 | [ErrorBody](#errorbody)（[詳細](#400-validationerror)） |
| 401 | 未認証、またはユーザーが削除済み | [ErrorBody](#errorbody)（[詳細](#401-unauthorized)） |
| 404 | 本人以外の `userId` | [ErrorBody](#errorbody)（[詳細](#404-notfound)） |
| 429 | 回数制限超過 | [ErrorBody](#errorbody)（[詳細](#429-ratelimited)） |
| 500 | サーバー内部エラー | [ErrorBody](#errorbody)（[詳細](#500-internalerror)） |

200 の例:

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "0b6f3c3e-5a8e-4c1e-9d6a-2f1b7e9a4c11",
        "userId": "6d1f2a90-3b4c-4e5f-8a7b-9c0d1e2f3a4b",
        "status": "paid",
        "currency": "JPY",
        "subtotalAmount": 3300,
        "totalAmount": 3300,
        "items": [
          {
            "productId": "SKU-001",
            "productName": "ノート",
            "unitPrice": 1100,
            "quantity": 3,
            "lineAmount": 3300
          }
        ],
        "note": "午前中に配達希望",
        "orderedAt": "2026-12-20T10:15:00.000Z",
        "createdAt": "2026-12-20T10:15:00.123Z",
        "updatedAt": "2026-12-20T10:15:00.123Z"
      }
    ],
    "nextCursor": "eyJvcmRlcmVkQXQiOiIyMDI2LTEyLTIwVDEwOjE1OjAwLjAwMFoiLCJpZCI6IjBiNmYifQ",
    "hasMore": true
  },
  "timestamp": "2026-12-23T00:00:00.000Z",
  "version": "v1"
}
```

---

### 注文の登録

```http
POST /api/v1/users/{userId}/orders
```

`operationId`: `createUserOrder`

指定ユーザーの注文を 1 件登録する。

- `status` は `placed` で作られる。`orderedAt` はサーバーの現在時刻。
- `subtotalAmount`・`totalAmount`・各明細の `lineAmount` はサーバーが計算する（クライアントの値は信用しない）。`id`・`userId`・`status`・金額はリクエストで受け付けない。
- 商品名と単価は注文時点の値として保存し、後で商品が変わっても履歴は変えない。
- `Idempotency-Key` は必須。同じキーで同じ内容が再送された場合は、新規作成せず最初の結果（201 と同じ本文・`Location`）を返す。同じキーで内容が違う場合は 409。

> **要確認**: 商品テーブルがないため、現状は単価をクライアントから受け取っている。実際の購入処理に使う場合は、サーバー側で商品テーブルから単価を引くこと。

#### パラメータ

| 名前 | 場所 | 型 | 必須 | 説明 |
| --- | --- | --- | --- | --- |
| `userId` | path | string (uuid) | 必須 | ユーザー ID。認証ユーザー自身の ID のみ許可（それ以外は 404） |
| `Idempotency-Key` | header | string | 必須 | 冪等キー（クライアントが生成する UUID など）。1〜255 文字。通信のリトライで再送するときは同じ値を送る。キーはユーザーごとに一意として扱う。省略すると 400 |

#### リクエストボディ

必須。`application/json`、スキーマは [CreateOrderRequest](#createorderrequest)。

```json
{
  "currency": "JPY",
  "items": [
    {
      "productId": "SKU-001",
      "productName": "ノート",
      "unitPrice": 1100,
      "quantity": 3
    }
  ],
  "note": "午前中に配達希望"
}
```

#### レスポンス

| ステータス | 内容 | 本文 |
| --- | --- | --- |
| 201 | 登録された注文。同じ `Idempotency-Key` での再送時も、最初の結果を同じ形で返す。`Location` ヘッダに作成された注文の URL（`/api/v1/orders/{orderId}`） | [OrderResponse](#orderresponse) |
| 400 | 入力値が不正、`Idempotency-Key` がない | [ErrorBody](#errorbody)（[詳細](#400-validationerror)） |
| 401 | 未認証、またはユーザーが削除済み | [ErrorBody](#errorbody)（[詳細](#401-unauthorized)） |
| 404 | 本人以外の `userId` | [ErrorBody](#errorbody)（[詳細](#404-notfound)） |
| 409 | 同じ `Idempotency-Key` で異なる内容 | [ErrorBody](#errorbody)（[詳細](#409-idempotencyconflict)） |
| 413 | リクエストボディが大きすぎる | [ErrorBody](#errorbody)（[詳細](#413-payloadtoolarge)） |
| 429 | 回数制限超過 | [ErrorBody](#errorbody)（[詳細](#429-ratelimited)） |
| 500 | サーバー内部エラー | [ErrorBody](#errorbody)（[詳細](#500-internalerror)） |

---

### 注文の詳細取得

```http
GET /api/v1/orders/{orderId}
```

`operationId`: `getOrder`

注文 1 件を明細付きで返す。注文の持ち主以外や、UUID の形式でない `orderId` には、存在しない場合と同じく 404 を返す。

#### パラメータ

| 名前 | 場所 | 型 | 必須 | 説明 |
| --- | --- | --- | --- | --- |
| `orderId` | path | string (uuid) | 必須 | 注文 ID |

#### リクエストボディ

なし。

#### レスポンス

| ステータス | 内容 | 本文 |
| --- | --- | --- |
| 200 | 注文の詳細 | [OrderResponse](#orderresponse) |
| 401 | 未認証、またはユーザーが削除済み | [ErrorBody](#errorbody)（[詳細](#401-unauthorized)） |
| 404 | 注文が存在しない、または持ち主ではない | [ErrorBody](#errorbody)（[詳細](#404-notfound)） |
| 429 | 回数制限超過 | [ErrorBody](#errorbody)（[詳細](#429-ratelimited)） |
| 500 | サーバー内部エラー | [ErrorBody](#errorbody)（[詳細](#500-internalerror)） |

---

## エラーレスポンス

本文はすべて [ErrorBody](#errorbody)。`error.code` の一覧は [ErrorCode](#errorcode)。

### 400 ValidationError

入力値が不正（`VALIDATION_ERROR` / `INVALID_JSON` / `UNSUPPORTED_BODY`）。`VALIDATION_ERROR` では `details` に項目ごとのエラーを入れる。

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": {
      "items.0.quantity": ["must be greater than or equal to 1"]
    }
  },
  "timestamp": "2026-12-23T00:00:00.000Z"
}
```

### 401 Unauthorized

アクセストークンがない・不正・期限切れ（`UNAUTHORIZED` / `INVALID_TOKEN`）。トークンは有効でもユーザーが削除済みの場合も 401（`UNAUTHORIZED`）。

### 404 NotFound

注文が存在しない、または本人以外のユーザー・注文を指定した（`NOT_FOUND`）。存在の有無を外から区別できないよう、どちらも同じレスポンスにする。

### 409 IdempotencyConflict

同じ `Idempotency-Key` で異なる内容が送られた（`IDEMPOTENCY_CONFLICT`）。

### 413 PayloadTooLarge

リクエストボディが大きすぎる（`PAYLOAD_TOO_LARGE`、上限 10kb）。

### 429 RateLimited

回数制限を超えた（`RATE_LIMITED`。認証済みユーザーごとに 1 時間 1000 リクエスト）。

| ヘッダ | 型 | 説明 |
| --- | --- | --- |
| `Retry-After` | integer（0 以上） | 再試行できるまでの秒数 |

### 500 InternalError

サーバー内部エラー（`INTERNAL_ERROR`）。内部メッセージ（SQL やスタックトレース）は返さない。

## スキーマ

### Order

注文。追加のプロパティは持たない。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `id` | string (uuid) | 必須 | サーバーが採番 |
| `userId` | string (uuid) | 必須 | |
| `status` | [OrderStatus](#orderstatus) | 必須 | |
| `currency` | [Currency](#currency) | 必須 | |
| `subtotalAmount` | integer（0 以上） | 必須 | 明細の `lineAmount` の合計（サーバーが計算） |
| `totalAmount` | integer（0 以上） | 必須 | 支払い総額（サーバーが計算） |
| `items` | [OrderItem](#orderitem)[]（1〜100 件） | 必須 | |
| `note` | string（最大 500 文字） | 任意 | 注文メモ |
| `orderedAt` | string (date-time) | 必須 | 注文日時。並び順とカーソルの基準 |
| `createdAt` | string (date-time) | 必須 | |
| `updatedAt` | string (date-time) | 必須 | |

### OrderItem

注文の明細。追加のプロパティは持たない。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `productId` | string（1〜64 文字） | 必須 | 商品 ID（SKU） |
| `productName` | string（1〜200 文字） | 必須 | 注文時点の商品名（後で商品名が変わっても履歴は変えない） |
| `unitPrice` | integer（0〜1,000,000,000） | 必須 | 注文時点の単価（通貨の最小単位） |
| `quantity` | integer（1〜999） | 必須 | |
| `lineAmount` | integer（0 以上） | 必須 | `unitPrice × quantity`（サーバーが計算） |

### OrderStatus

注文ステータス。登録直後は `placed`。

string: `placed` / `paid` / `shipped` / `delivered` / `cancelled`

### Currency

ISO 4217 通貨コード。string、パターン `^[A-Z]{3}$`（例: `JPY`）。

### CreateOrderRequest

注文登録のリクエスト本文。`id`・`userId`・`status`・金額・`orderedAt` は受け付けない（送ると 400）。追加のプロパティは持たない。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `currency` | [Currency](#currency) | 必須 | |
| `items` | [CreateOrderItem](#createorderitem)[]（1〜100 件） | 必須 | |
| `note` | string（最大 500 文字） | 任意 | 注文メモ |

### CreateOrderItem

注文登録リクエストの明細。追加のプロパティは持たない。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `productId` | string（1〜64 文字） | 必須 | |
| `productName` | string（1〜200 文字） | 必須 | |
| `unitPrice` | integer（0〜1,000,000,000） | 必須 | 上限は、合計金額（100 件 × 999 個 × 単価）が JavaScript で正確に扱える整数の範囲に収まるようにするため |
| `quantity` | integer（1〜999） | 必須 | |

### OrderList

注文一覧の `data`。追加のプロパティは持たない。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `items` | [Order](#order)[] | 必須 | |
| `nextCursor` | string \| null | 必須 | 次のページを取るための `cursor`。最後のページでは `null` |
| `hasMore` | boolean | 必須 | 次のページがあるか |

### SuccessEnvelope

成功レスポンスの共通エンベロープ（`SuccessBody<T>`）。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `success` | `true` | 必須 | |
| `data` | 任意 | 必須 | エンドポイントごとの本体 |
| `timestamp` | string (date-time) | 必須 | |
| `version` | string | 必須 | |

### OrderResponse

`data` が [Order](#order) の [SuccessEnvelope](#successenvelope)。

### ErrorBody

エラーレスポンス（`ErrorBody`）。追加のプロパティは持たない。

| フィールド | 型 | 必須 | 説明 |
| --- | --- | --- | --- |
| `success` | `false` | 必須 | |
| `error.code` | [ErrorCode](#errorcode) | 必須 | |
| `error.message` | string | 必須 | |
| `error.details` | object（キーごとに string[]） | 任意 | フィールドごとのエラー（`FieldErrors`） |
| `timestamp` | string (date-time) | 必須 | |

### ErrorCode

エラーコード。正本は [`src/api/contract.ts`](../src/api/contract.ts) の `ERROR_CODES`。

| コード | 主な HTTP ステータス |
| --- | --- |
| `VALIDATION_ERROR` | 400 |
| `INVALID_JSON` | 400 |
| `UNSUPPORTED_BODY` | 400 |
| `UNAUTHORIZED` | 401 |
| `INVALID_TOKEN` | 401 |
| `NOT_FOUND` | 404 |
| `IDEMPOTENCY_CONFLICT` | 409 |
| `PAYLOAD_TOO_LARGE` | 413 |
| `RATE_LIMITED` | 429 |
| `INTERNAL_ERROR` | 500 |
