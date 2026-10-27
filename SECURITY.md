# Security policy

## Reporting a vulnerability

Please report security issues **privately** through GitHub's private vulnerability reporting:
open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a
public issue or pull request for a vulnerability.

Include what you found, the version or commit, the steps to reproduce it, and the impact you
believe it has. I will acknowledge a report as soon as I can; this is a single-maintainer
project, so there is no guaranteed response time.

## Scope

In scope:

- **The desktop app** (`apps/desktop`): the Electron main/preload boundary, IPC, file and
  credential handling, deep-link handling (`yui://`), the update path, and the protected
  overlay's content-protection behavior.
- **The API** (`apps/api`) and the web app's authentication and account flows (`apps/web`).

Out of scope:

- Vulnerabilities in third-party dependencies or model weights with no demonstrated impact on
  Yui (report those upstream).
- Findings that need a machine you already control with administrator rights.
- Denial of service through volume, social engineering, and physical access.
- Anything on systems that are not Yui's.

Please test only against your own installation and your own account.
