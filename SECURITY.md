# Security Policy

## Reporting a Vulnerability

Don't open a public GitHub issue. Report the vulnerability privately:

- Email **security@superdoc.dev**, our single point of contact for vulnerability
  reports.
- Or use [GitHub private vulnerability reporting](https://github.com/superdoc/docx-editor/security/advisories/new).

We acknowledge reports within **2 business days** and send a status update
within **7 days**. Our [disclosure policy](https://docs.superdoc.dev/resources/security/#vulnerability-disclosure-policy)
covers what we treat as a vulnerability, what to include, which packages it
covers, how we handle reports, and how fixes are announced.

## Supported Versions

Security fixes land in the latest patch release of each supported `superdoc`
line, so upgrading within your major version is enough to receive them. Other
SuperDoc packages, including the 1.x line's `@superdoc-dev/*` packages and the
`@harbour-enterprises/superdoc` mirror, receive fixes in their latest release.

| `superdoc` line | npm dist-tag | Supported                          |
| --------------- | ------------ | ---------------------------------- |
| 2.x             | `latest`     | ✅ Supported                       |
| 1.x             | `legacy`     | ✅ Supported                       |
| Pre-releases    | `next`       | ⚠️ Best effort, not for production |
| Below 1.0       |              | ❌ No longer supported             |
