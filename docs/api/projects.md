# 案件 API リファレンス

案件（Project）を削除するエンドポイント。作業時間の記録（`POST /api/v1/entries`）は、ここで作られた案件を参照する。

## DELETE /api/v1/projects/:projectId

案件を 1 件削除する。認証必須（`Authorization: Bearer <accessToken>`）。

削除できるのは案件の作成者だけ。作成者でない利用者は 403 を受け取り、案件は残る。作成者のアカウントが削除されていた案件は、誰も削除できない。

### パスパラメータ

| 名前 | 型 | 制約 |
| --- | --- | --- |
| `projectId` | UUID 文字列 | UUID 形式であること |

### レスポンス: 200 OK

```json
{
  "success": true,
  "data": {
    "id": "22222222-2222-4222-8222-222222222222"
  },
  "timestamp": "2026-12-24T08:00:00.000Z",
  "version": "1.0"
}
```

### エラー

| HTTP | `error.code` | 条件 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | `projectId` が UUID 形式でない（`details.projectId` に理由） |
| 401 | `UNAUTHORIZED` | `Authorization` ヘッダがない、または形式が `Bearer` ではない |
| 401 | `INVALID_TOKEN` | アクセストークンが無効または期限切れ |
| 403 | `FORBIDDEN` | 案件の作成者ではない、または作成者が存在しない |
| 404 | `NOT_FOUND` | その ID の案件が存在しない |
| 409 | `CONFLICT` | 案件に作業時間の記録が 1 件以上残っている。記録を先に削除する必要がある |

### 保存先

`Project` テーブル（マイグレーション `20261224000100_add_projects`、作成者は `20261224000200_add_project_creator` の `createdById`）。作成者の利用者が削除されると `createdById` は空になる（SET NULL）。`TimeEntry.projectId` は RESTRICT の外部キーで、記録が残っている案件は DB が削除を拒否する。API はこの拒否を 409 に変換する。
