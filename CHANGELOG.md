# Changelog

## [0.2.0] - 2026-12-30

### Added
- feat(calculator): add four arithmetic operations with zero-division guard（fc5825a）
- feat(hooks): add PreToolUse hook for Edit and Write（1ec2dc6）
- feat: add python webserver and claude agent sdk samples（cea8bde）
- feat(api): only the creator can delete a project（21d8eaa）
- feat(api): delete projects that have no recorded time（fd0b438）
- feat(ci): add quality gate workflow with security scan and autofix（4c08893）
- feat(api): implement order history API（3d089b9）
- feat(auth): throttle failed logins per account（028ca92）
- feat(auth): rate-limit login and refresh per client IP（c76aef9）
- feat(auth): shorten access token lifetime to 15 minutes（49e3417）
- feat(auth): add client auth and API client with silent refresh（62e1d65）
- feat(auth): add JWT auth API with rotating refresh tokens（eebaed0）
- feat(db): add Prisma schema baseline and RefreshToken table（73a324c）
- feat(auth): add JWT decode, expiry check and token store（d04bd84）
- feat(profile): add mobile-first responsive user profile page（9912a8d）
- feat(skills): add complexity analysis scripts to code-review-specialist（8064c40）
- feat: add PostToolUse hook to auto-format code on Write/Edit（36b2619）
- feat: add doc-generator and code-review-specialist skills（6d81708）
- feat: add Claude slash commands and git-check hook（61df07a）

### Changed
- refactor(auth): name the JWT segment count and base64 block size in jwt（1a4a2b0）
- refactor(auth): name the 401 and 409 statuses in auth-client（73229c1）
- refactor(auth): name the 401 status in api-client（dfbcddc）
- refactor: share MS_PER_SECOND across server and client（a81ab78）
- refactor(middleware): name the ms-per-second factor in rate-limit（dc248fc）
- refactor(repositories): share the revoke-if-active update（c12047f）
- refactor(repositories): extract the date-range and cursor filters（216281a）
- refactor(repositories): share the single-order lookup（c078275）
- refactor(repositories): share one P2003 constant and code reader（66941d5）
- refactor(auth): share the API contract between server and client（b7e9c0e）

### Fixed
- fix(skills): align new-branch with the CLAUDE.md branch names（caff9a8）
- fix(skills): make release-prep work in this repo（1d1ba94）
- fix(agent): create the managed agent once with a restricted toolset（edf27a9）
- fix(api): read Prisma's foreign key error shape and map project FK too（ee4afdf）
- fix(api): reject unknown projects on POST /entries（1a0ae9f）
- fix(api): harden POST /entries against deleted owners and floods（6b2e69c）
- fix(security): suppress false positive on dummy bcrypt hash（8b3875e）
- fix(api): return 401 for deleted users on every order endpoint（ed1fe91）
- fix(api): return 401 when a deleted user places an order（97ae6ef）
- fix(claude): redact secrets and use gitleaks dir/git in security-secrets（0656a0e）
- fix(log): fix the console format string so messages are printed literally（d1e76e0）
- fix(profile): only render http(s) URLs for website and avatar（eea62b3）
- fix(claude): align pr-checklist with CLAUDE.md pre-PR checks（5c96153）
- fix(deps): override mysql2 and parse5 to clear high-severity audit findings（e9fdf05）
- fix(auth): stop selecting passwordHash in findById（403d747）
- fix(prisma): set updatedAt automatically on User and Task（de66369）
- fix(deps): override effect to 3.22.6 to resolve high-severity audit（2c93d94）
- fix(auth): match the login email regardless of letter case（8a65bb5）
- fix(auth): fall back to a still-valid token when an early refresh fails（c63bc19）
- fix(auth): keep the refresh cookie when refresh fails with a server error（2974e61）
- fix(auth): keep the client's token when refresh fails for a temporary reason（d41d8fe）
- fix(server): return 4xx instead of 500 for unreadable request bodies（ba40606）
- fix(auth): stop concurrent tab refreshes from logging the user out（6122684）
- fix(db): let prisma generate run without DATABASE_URL（5297094）
- fix(auth): stop leaking JWT claims in logs and harden edge cases（32c224c）
- fix(profile): truncate long usernames to one line with ellipsis（6433c85）
- fix(hooks): report formatter failures and prefer ruff in format-code.sh（3d1b435）
- fix: place skill frontmatter at top of SKILL.md files（64371df）
- fix: resolve shellcheck and ruff findings in hook scripts（917e2e8）
- fix: make Python hook scripts executable（f1a9cab）
- fix: make Claude hook scripts executable（4ec255c）
- fix: make Codex hook scripts executable（dbec71a）
- fix: replace absolute paths with relative paths in agent configs（fbfd7c8）

### Documentation
- docs: add time entry requirements（24bf5ca）
- docs(api): align order history spec with the implementation（cbe5351）
- docs(api): add order history OpenAPI spec and reference docs（db3f054）
- docs(claude): trim derivable content from CLAUDE.md files（c94da97）
- docs(claude): add architecture overview and single-test commands to CLAUDE.md（bb23bbc）
- docs(auth): remove stray code fence markers from sequence diagram（be85ecc）
- docs: describe the API contract and docs/ in CLAUDE.md（d6556a8）
- docs(auth): add JWT auth API reference and operations guide（b59ec3e）
- docs: align CLAUDE.md with the actual stack（a15eccd）
- docs: add Brave Web Search usage rule to CLAUDE.md（cfa3d30）
- docs(skills): document helper scripts in code-review-specialist SKILL.md（1c44fea）
- docs: translate hooks README to Japanese（a8fb1d0）
- docs: add API module CLAUDE.md for src/api（00af43f）
- docs: translate CLAUDE.md and optimize command to Japanese（11191c6）
