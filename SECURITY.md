# Security

EvidenceReceipt fetches untrusted public webpages. Its default protections are:

- only `http` and `https` URLs are accepted
- credentials embedded in URLs are rejected
- loopback, private, link-local, and reserved addresses are blocked
- every HTTP redirect is validated before it is followed
- response size and request duration are limited
- fetched scripts are never preserved in snapshots
- reports escape all captured text before rendering it
- the standalone setup UI binds only to `127.0.0.1`, requires a random per-launch token, limits request sizes, and shuts down after use

Private-network fetching can be enabled with `EVIDENCE_RECEIPT_ALLOW_PRIVATE_NETWORKS=1` for deliberate local testing. Do not enable it for general web research.

Browser rendering is a best-effort fallback that uses a locally installed Chrome or Edge executable. Requests made by the browser are checked against the same public-network policy.

Do not use EvidenceReceipt to bypass authentication, CAPTCHA, access controls, or a website's usage restrictions.
