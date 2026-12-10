# In-app assistant HTTP

> AI documentation reminder: when behavior in this area changes, update the related ADRs, architecture docs, context packs, and README files in the same change.

Register exact `POST /api/assistant` after existing TLS, authentication and organization middleware. The Root resolves the original authenticated browser document. A bearer token, organization or workspace selection alone does not supply this capability. No global caller fallback is allowed. The service repeats business authorization.

Raw JSON, content type, bytes, eight active responses and the existing 12-second delivery deadline are bounded. Replies are correlated, validated and noncacheable. Original handler and caller permission fences run after waits. Exceptions and raw provider bodies never become public errors. Closing a response ends delivery without proving the accepted job settled. The host owns Stop and independent cleanup. This adapter is not selected by default startup; Root/document/action and central route policy must be composed and qualified before activation.
