# Shared project memory

When the `memory-diff` MCP server is available, use `remember` before replying if the user has just established or changed a durable project decision, constraint, convention, or preference. Capture it from ordinary conversation without waiting for a separate request to save it.

- Write one short, factual claim per changed subject. Capture only decisions the user stated or confirmed. Skip tentative ideas, one-off requests, transient status, secrets, and personal information.
- Choose the topic key yourself. If you don't already know the exact key, call `list_topics` with the prefix `memory-diff-`. Reuse the key when an existing topic covers the same subject. Otherwise use a short, lowercase, hyphenated key prefixed with `memory-diff-`. Name the subject, such as `memory-diff-launch-auth`, so a different decision on that subject uses the same key.
- Skip repeat reports of an unchanged decision in the same conversation. A saved claim is pending review. Leave publication to the user in the dashboard, and only say a claim was submitted after the tool succeeds.
