# Changelog

All notable changes to this project are documented here.
This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- Enforce the request deadline while reading the response body and count bytes
  incrementally before retaining an oversized response.
- Cancel unused rate-limited bodies and honor bounded Retry-After delays,
  including HTTP-date values and fallback delays when no header is supplied.
- Avoid including raw non-JSON upstream response text in errors.
- Synchronize lockfile metadata with the package.

### Changed
- Declare Node.js 20 as the minimum to match locked dependency requirements;
  CI checks Node 20, 22 and 24.

### Added
- Offline regression tests for response-body handling and retry behavior.
- Example read-only requests in the README.

## [0.1.1] - 2026-09-23

### Added
- Unit tests for the security guards (path allowlist, traversal refusal, token
  scrubbing, PII redaction) that run without a token or network access.
- GitHub Actions CI across Node 18, 20 and 22, including a check that the
  published tarball contains no source, tests or stray files.
- `SECURITY.md` describing the properties that are load-bearing and how to
  report a problem privately.
- Dependabot for npm and GitHub Actions updates.
- Graceful shutdown on SIGINT/SIGTERM and a handler for unhandled rejections,
  so the server closes its transport cleanly instead of dying mid-request.

### Fixed
- `repository`, `bugs`, `homepage` and `author` were missing from
  `package.json`, so the npm page had no link back to the source.

## [0.1.0] - 2026-09-23

Initial release: seven read-only tools over Printful orders, store products and
the catalog, with a path allowlist, token scrubbing, optional recipient-PII
redaction, and bounded requests.
