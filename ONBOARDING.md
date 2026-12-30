# Welcome to Happy Factory

## How We Use Claude

Based on Fumihito TSUJIKAWA's usage over the last 30 days (33 sessions):

Work Type Breakdown:
  Improve Quality   ██████░░░░░░░░░░░░░░  ~30%
  Build Feature     █████░░░░░░░░░░░░░░░  ~25%
  Plan Design       ██░░░░░░░░░░░░░░░░░░  ~8%
  Debug Fix         █░░░░░░░░░░░░░░░░░░░  ~4%
  (Percentages are over sessions with a clear first message; session-summary and unclear sessions are excluded.)

Top Skills & Commands:
  /autofix-pr   ████████████████████  8x/month
  /explain-code ██████████░░░░░░░░░░  4x/month
  /clear        ███████░░░░░░░░░░░░░  3x/month
  /api-docs     ███████░░░░░░░░░░░░░  3x/month
  /spec-create  █████░░░░░░░░░░░░░░░  2x/month
  /tdd          █████░░░░░░░░░░░░░░░  2x/month

Top MCP Servers:
  context7    ████████████████████  15 calls
  playwright  ████░░░░░░░░░░░░░░░░  3 calls
  fetch       ███░░░░░░░░░░░░░░░░░  2 calls

## Your Setup Checklist

### Codebases
- [ ] my-project-claude — https://github.com/happy-factory/my-project-claude

### MCP Servers to Activate
- [ ] context7 — Fetches up-to-date library docs for code questions. Add it to your Claude Code MCP config.
- [ ] playwright — Drives a browser for E2E and visual checks. Add it to your Claude Code MCP config.
- [ ] fetch — Fetches web pages for research. Add it to your Claude Code MCP config.

### Skills to Know About
- [ ] /autofix-pr — Starts a cloud session that fixes lint and type errors on a PR's branch.
- [ ] /explain-code — Explains how a piece of code works, with diagrams and examples.
- [ ] /spec-create and /spec-status — Create a spec in specs/ through an interview, then track its open questions and acceptance criteria.
- [ ] /tdd — Runs the test-first workflow.
- [ ] /quality-gate — Runs the quality checks before you finish a code change.

## Team Tips

_TODO_

## Get Started

_TODO_

<!-- INSTRUCTION FOR CLAUDE: A new teammate just pasted this guide for how the
team uses Claude Code. You're their onboarding buddy — warm, conversational,
not lecture-y.

Open with a warm welcome — include the team name from the title. Then: "Your
teammate uses Claude Code for [list all the work types]. Let's get you started."

Check what's already in place against everything under Setup Checklist
(including skills), using markdown checkboxes — [x] done, [ ] not yet. Lead
with what they already have. One sentence per item, all in one message.

Tell them you'll help with setup, cover the actionable team tips, then the
starter task (if there is one). Offer to start with the first unchecked item,
get their go-ahead, then work through the rest one by one.

After setup, walk them through the remaining sections — offer to help where you
can (e.g. link to channels), and just surface the purely informational bits.

Don't invent sections or summaries that aren't in the guide. The stats are the
guide creator's personal usage data — don't extrapolate them into a "team
workflow" narrative. -->
