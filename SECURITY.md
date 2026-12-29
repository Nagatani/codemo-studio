# Security Policy

## Supported Versions

Currently, security updates are provided for the latest commit on the `main` branch.

## Security Scope

CodemoStudio is designed as a **local-only** web application intended to run on `127.0.0.1` / `localhost`.
It communicates with a local VOICEVOX / VOICEVOX Nemo engine and reads/writes local cache and output files (`.cache/`, `out/`). Do not expose the local server directly to the public internet without authentication and a reverse proxy.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.
Instead, report vulnerabilities privately via GitHub's **Security Advisories** ("Report a vulnerability" in the Security tab of this repository).

Please include:
- A clear description of the issue and potential impact
- Steps to reproduce or a proof of concept
- Affected files or endpoints
