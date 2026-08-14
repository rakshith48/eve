---
"eve": patch
---

Resolve Slack bot tokens with the current workspace and thread identity across replies, interactions, proactive sends, and private-file downloads. Slack continuation tokens now include the workspace id when available, isolating sessions whose channel and thread ids collide across installations. Existing unscoped Slack sessions are not reused once an inbound event supplies a workspace id.
