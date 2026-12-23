# Contributing to Vprok

## Report a bug or suggest a change

Search open and closed issues first. If you find the same problem, add new evidence there. Otherwise, [choose an issue form](https://github.com/teezbeGood/vprok/issues/new/choose).

- **Bug report** — give the extension and Chrome versions, player, mode, steps to reproduce, expected result and what you saw. Separate observations from possible causes.
- **Feature request** — describe what you want to do and where the current experience falls short. Discussing larger changes before implementation can save rework.
- **Development task** — define the scope, what should stay unchanged and how to verify the result. This also works as a brief for a coding agent.

This repository is public. Remove tokens, signed media URLs, local paths and personal data from examples, screenshots and logs.

## Open a pull request

1. Start a focused branch from the latest `main`. If you lack write access, push the branch to your fork.
2. Add a regression test where practical. Follow the [development setup](README.en.md#development) and [testing guide](docs/testing.md) for the affected behavior.
3. Open a PR to `main` using the [template](.github/pull_request_template.md). Explain the problem, the change and how you verified it. Call out any effect on permissions, storage or traffic. Link an existing issue when relevant. A separate issue is optional.
4. If an agent helped, review the code and the evidence yourself. Leave the human notes section for your own comments and identify agent-written submissions.
5. Address review feedback and update your branch if `main` moves. The required `build` check must pass before merge. Maintainers follow the same PR process. A second reviewer is optional.

Keep generated packages, version bumps and release tags out of routine contributions.
