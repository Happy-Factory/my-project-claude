// ============================================================
// Custom Presentation Theme — pure Typst, no external packages
// Compatible with Typst 0.11+
// ============================================================

// ---- Palette -----------------------------------------------
#let primary   = rgb("#2563EB")   // blue-600
#let secondary = rgb("#0F172A")   // slate-900
#let accent    = rgb("#38BDF8")   // sky-400
#let surface   = rgb("#F8FAFC")   // slate-50
#let muted     = rgb("#94A3B8")   // slate-400
#let col-white = rgb("#FFFFFF")

// ---- Margins (keep in sync with #set page in main.typ) -----
#let mg-top    = 1.6cm
#let mg-bottom = 1.0cm
#let mg-left   = 1.8cm
#let mg-right  = 1.8cm

// ---- Typography --------------------------------------------
#let title-font = ("Noto Sans CJK JP", "IPAPGothic", "Noto Sans")
#let body-font  = ("Noto Sans CJK JP", "IPAPGothic", "Noto Sans")

// ---- Helpers -----------------------------------------------

// Escape the content-area margins to paint the full page
#let full-bleed(fill: secondary) = place(
  top + left,
  dx: -mg-left,
  dy: -mg-top,
  rect(
    width:  100% + mg-left + mg-right,
    height: 100% + mg-top  + mg-bottom,
    fill:   fill,
  ),
)

// Thin accent rule
#let hrule = line(length: 100%, stroke: 0.8pt + accent)

// Pill badge
#let badge(label, fill: accent, text-color: secondary) = box(
  fill:   fill,
  radius: 3pt,
  inset:  (x: 6pt, y: 2pt),
  text(size: 0.65em, weight: "semibold", fill: text-color, font: body-font, label),
)

// ---- Slide header / footer used by content-slide -----------
#let slide-header(title) = {
  set text(size: 0.9em, weight: "semibold", fill: secondary, font: title-font)
  stack(
    spacing: 5pt,
    text(title),
    hrule,
  )
}

#let slide-footer = context {
  stack(
    dir: ltr,
    spacing: 1fr,
    text(size: 0.6em, fill: muted, font: body-font, ""),
    text(size: 0.6em, fill: muted, font: body-font,
      counter(page).display("1"),
    ),
  )
}

// ---- Slide variants ----------------------------------------

/// Title slide — dark full-bleed with left accent bar
#let title-slide(title: "", subtitle: "", author: "", date: "") = {
  full-bleed(fill: secondary)
  // Left accent stripe
  place(
    top + left,
    dx: -mg-left,
    dy: -mg-top,
    rect(width: 8pt, height: 100% + mg-top + mg-bottom, fill: primary),
  )
  align(horizon,
    pad(left: 16pt,
      stack(
        spacing: 14pt,
        text(size: 2.2em, weight: "bold",   fill: col-white, font: title-font, title),
        if subtitle != "" {
          text(size: 1.05em, fill: accent, font: body-font, subtitle)
        },
        line(length: 100%, stroke: 0.8pt + accent),
        stack(
          dir: ltr,
          spacing: 1fr,
          text(size: 0.8em, fill: muted, font: body-font, author),
          text(size: 0.8em, fill: muted, font: body-font, date),
        ),
      )
    )
  )
  pagebreak()
}

/// Section divider — primary-colour full bleed
#let section-slide(body) = {
  full-bleed(fill: primary)
  align(horizon + center,
    text(size: 1.9em, weight: "bold", fill: col-white, font: title-font, body)
  )
  pagebreak()
}

/// Standard content slide with header + footer
#let content-slide(title: "", body) = {
  // Header
  place(top,   dy: -mg-top + 10pt,  slide-header(title))
  // Footer
  place(bottom, dy: mg-bottom - 8pt, slide-footer)
  // Body (vertical padding avoids header/footer overlap)
  set text(font: body-font, size: 0.95em, fill: secondary)
  pad(top: 24pt, bottom: 20pt, body)
  pagebreak()
}

/// Two-column slide
#let two-col-slide(title: "", left: [], right: []) = {
  content-slide(title: title,
    grid(
      columns: (1fr, 1fr),
      column-gutter: 20pt,
      left,
      right,
    )
  )
}

/// Closing slide
#let end-slide(message: "ご清聴ありがとうございました") = {
  full-bleed(fill: secondary)
  place(
    bottom + left,
    dx: -mg-left,
    dy: mg-bottom,
    rect(width: 100% + mg-left + mg-right, height: 8pt, fill: primary),
  )
  align(horizon + center,
    text(size: 1.9em, weight: "bold", fill: col-white, font: title-font, message)
  )
}
