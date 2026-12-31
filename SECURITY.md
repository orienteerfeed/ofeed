# Security Policy

## Supported Versions

Security fixes target the latest stable OFeed release. We recommend running the
[latest stable version](https://github.com/orienteerfeed/ofeed/releases/latest)
and following the
[release notes](https://github.com/orienteerfeed/ofeed/releases).

| Version                                   | Supported          |
| ----------------------------------------- | ------------------ |
| Latest stable release                     | :white_check_mark: |
| Older stable releases                     | :x:                |
| Release candidates and development builds | Best effort        |

Older releases do not receive routine security backports. Fixes are delivered
through the normal release process; release candidates are intended for testing,
not as a substitute for a supported stable release.

## Reporting a Vulnerability

Please report suspected security vulnerabilities privately using
[GitHub Private Vulnerability Reporting](https://github.com/orienteerfeed/ofeed/security/advisories/new).
If the form is unavailable, contact a maintainer privately through the
[official OFeed Discord community](https://discord.gg/YWURC23tHZ) to arrange an
alternative secure reporting channel. Do not send vulnerability details or
sensitive data in Discord messages.

**Do not disclose vulnerabilities, exploit details, credentials or personal data
in public issues, pull requests, Discord channels or other public forums.**

Reports are welcome for the OFeed client, API (REST, GraphQL and MCP), Board,
integrations, import processing, official distribution images and deployment
configuration maintained in this repository. Pay particular attention to
authentication, cross-event authorization, unpublished competition data,
personal data and entry/payment integrity.

Please include:

- Affected component, version or commit SHA, and deployment type.
- A description of the vulnerability, prerequisites and potential impact.
- Minimal, reproducible steps or a sanitized proof of concept.
- Relevant sanitized logs or screenshots, and any suggested mitigation.

Use synthetic data and a local instance you control to reproduce issues. Do not
access other users' accounts or data, disrupt events, run denial-of-service
tests, or test systems without explicit authorization. Stop testing if sensitive
data is encountered and report the issue without collecting or sharing that
data.

## Coordinated Disclosure

We aim to acknowledge reports within seven calendar days and provide progress
updates at least every two weeks while actively investigating, when possible.
These are best-effort targets for an open-source project, not guaranteed service
levels.

Maintainers will triage the report, assess severity and affected versions,
coordinate a fix for confirmed vulnerabilities and explain the outcome if the
report is a duplicate, cannot be reproduced or is out of scope. Fix timing
depends on severity and complexity.

Please allow maintainers a reasonable opportunity to investigate and release a
fix before public disclosure. Where appropriate, we will coordinate publication
through a
[GitHub Security Advisory](https://github.com/orienteerfeed/ofeed/security/advisories)
and request a CVE. Reporter credit can be included with consent.

Thank you for helping keep OFeed and the orienteering community safe.

## Further Reading

- [Threat model](docs/security/threat-model.md)
- [Data protection](docs/security/data-protection.md)
- [Deployment guidance](docs/ops/deployment.md)
