# 作業時間記録 API リファレンス

利用者が案件（`project_id`）に対して作業時間を記録するエンドポイント（REQ-001）。

## POST /api/v1/entries

作業時間を 1 件記録する。認証必須（`Authorization: Bearer <accessToken>`）。

### リクエスト

```json
{
  "project_id": "22222222-2222-4222-8222-222222222222",
  "duration": 1800
}
```

| フィールド | 型 | 必須 | 制約 |
| --- | --- | --- | --- |
| `project_id` | UUID 文字列 | はい | UUID 形式で、存在する案件の ID であること |
| `duration` | 整数（秒） | はい | 1 以上 86400（24 時間）以下。小数・文字列は不可 |

記録の所有者は必ずアクセストークンの利用者になる。リクエストボディの `userId` などは無視される。

### レスポンス: 201 Created

```json
{
  "success": true,
  "data": {
    "id": "b3f1c9de-0a51-4c7e-9d2a-7e0f4f2a9c10",
    "project_id": "22222222-2222-4222-8222-222222222222",
    "duration": 1800
  },
  "timestamp": "2026-12-24T08:00:00.000Z",
  "version": "1.0"
}
```

### エラー

| HTTP | `error.code` | 条件 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | フィールドの欠落・形式・範囲の誤り、または存在しない `project_id`（`details.project_id` に `Project does not exist`） |
| 400 | `INVALID_JSON` | ボディが JSON として不正 |
| 401 | `UNAUTHORIZED` | `Authorization` ヘッダがない、または形式が `Bearer` ではない |
| 401 | `INVALID_TOKEN` | アクセストークンが無効または期限切れ |
| 401 | `UNAUTHORIZED` | トークンは有効だが利用者が削除されている（`User no longer exists`） |
| 429 | `RATE_LIMITED` | 同一利用者の記録数が上限を超えた。`Retry-After` ヘッダで待機秒数を返す（既定 1000 件/時） |

### 保存先

`TimeEntry` テーブル（マイグレーション `20261224000000_add_time_entries`）。`project_id` は `Project` テーブル（`20261224000100_add_projects`）を参照し、案件の削除は記録が残っている間は拒否される（RESTRICT）。`duration` の範囲は
API の検証に加え、DB の CHECK 制約 `TimeEntry_duration_range` でも担保する。利用者を削除すると記録も削除される（CASCADE）。
