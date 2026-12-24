# ドキュメント

| ドキュメント | 内容 |
| --- | --- |
| [認証 API リファレンス](api/auth.md) | トークン設計、レスポンス形式、各エンドポイント、ローテーションと再利用検知、Cookie、エラーコード、クライアントの動作 |
| [作業時間記録 API リファレンス](api/entries.md) | `POST /api/v1/entries` の入力制約、レスポンス、エラーコード、保存先 |
| [認証 API の運用ガイド](operations/auth.md) | 環境変数、`TRUST_PROXY`、レート制限、DB マイグレーション、ローカル開発 |

API の型とエラーコードの正本は [`src/api/contract.ts`](../src/api/contract.ts)。
