# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's
"Report a vulnerability" button (private security advisory) on this
repository. Include the version or commit, steps to reproduce, and the impact.

We aim to acknowledge reports within 7 days and to agree a disclosure date
with you before publishing a fix.

## Scope

In scope for Doctor:

- Doctor spawning a process, making a network call, or writing to any file.
- A config file (especially a project-level one in a cloned repository) that
  makes Doctor crash, hang, print unmasked secrets, inject terminal escape
  sequences, or hide or change findings.

Out of scope: vulnerabilities in the MCP servers that Doctor reports on.
Report those to the server's maintainers.

## Supported versions

Only the latest commit on the default branch is supported until the first
release.
