＃# TDD Workflow
When the user asks to "implement" or "add feature":
1. Invoke `tdd-test-writer` agent    - Input: feature description    - Output: test file    - Verify: tests FAIL (red)
2. Invoke `tdd-implementer` agent      - Input: test file path (NOT the test content analysis)    - Output: implementation    - Verify: tests PASS (green)
3. Invoke `tdd-refactorer` agent    - Input: implementation file path    - Output: refactored code    - Verify: tests still PASS
