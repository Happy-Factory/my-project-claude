// ============================================================
// Presentation entry point
// Usage: typst compile main.typ
// ============================================================

#import "theme.typ": *

// ---- Global page settings ----------------------------------
#set page(
  paper:  "presentation-16-9",
  fill:   surface,
  margin: (top: mg-top, bottom: mg-bottom, left: mg-left, right: mg-right),
)
#set text(font: body-font, size: 20pt, fill: secondary)
#show link: underline

// ============================================================
// Slides
// ============================================================

// 1. Title
#title-slide(
  title:    "プレゼンテーションのタイトル",
  subtitle: "サブタイトルをここに",
  author:   "発表者名",
  date:     "2026年12月",
)

// 2. Agenda
#content-slide(title: "アジェンダ")[
  #set list(marker: [→])
  - 背景と課題
  - 提案内容
  - 実装詳細
  - デモ
  - まとめ
]

// 3. Section: 背景
#section-slide[背景と課題]

#content-slide(title: "背景と課題")[
  現状の課題を記述します。

  #v(10pt)
  #badge("重要") 優先度の高いポイントにはバッジを使えます。

  #v(10pt)
  - 課題 1：〇〇
  - 課題 2：△△
  - 課題 3：××
]

// 4. Section: 提案
#section-slide[提案内容]

#two-col-slide(title: "提案内容の比較",
  left: [
    *現状*
    #v(6pt)
    - 手動の作業が多い
    - エラーが発生しやすい
    - スケールしない
  ],
  right: [
    *提案*
    #v(6pt)
    - 自動化による効率化 #badge("NEW", fill: primary, text-color: col-white)
    - エラー検出の仕組み
    - 水平スケール対応
  ],
)

// 5. Section: 実装
#section-slide[実装詳細]

#content-slide(title: "アーキテクチャ概要")[
  ```
  Client → API Gateway → Service → DB
                       ↘ Cache
  ```

  #v(10pt)
  詳細は設計ドキュメントを参照してください。
]

// 6. まとめ
#content-slide(title: "まとめ")[
  #set enum(numbering: "1.")
  + 課題 A を解決する
  + 課題 B を解決する
  + 次のステップ：〇〇

  #v(14pt)
  #align(center, badge("Q&A 歓迎", fill: accent, text-color: secondary))
]

// 7. End
#end-slide(message: "ご清聴ありがとうございました")
