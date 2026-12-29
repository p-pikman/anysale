# Release checklist

## Before a tag

- Use a fresh clone. Follow the [quickstart](../README.md) with no developer environment, real mailbox or model credentials. Verify the dashboard and one draft.
- Run the [test suite](../CONTRIBUTING.md) and review all CI jobs for the commit being tagged. Confirm that formatting, the build and the PostgreSQL scenario pass.
- Review `git ls-files` and the staged diff. Scan the candidate and Git history with a secret scanner. Inspect screenshots and fixtures manually. Check license and attribution for every new asset.
- Review `npm audit`, release notes and dependency changes. Verify the built `dependencies.txt`. Record any schema changes, migration and recovery steps.
- Keep security reports private. Review issue templates, the security contact and dependency update configuration.
- Update the changelog and version. Tag a tested commit, describe known limitations, and verify that the source archive contains everything required for a fresh installation.

## Community references

The [2026 GitHub Octoverse engagement rankings](https://github.blog/news-insights/octoverse/octoverse-commits-pushes-reach-new-highs-in-2026-as-developers-build-with-agents/) distinguish community-led and product-led projects. The practices below are useful regardless of repository size.

| Reference | Practice in this repository |
| --- | --- |
| [VS Code contributor entry points](https://github.com/microsoft/vscode#contributing) | The README links directly to the quickstart, issues and contribution guide. |
| [Home Assistant testing guide](https://contributors.home-assistant.io/core/development/testing/) | Fast local tests are separate from a database and browser run. |
| [Open Source Guides](https://opensource.guide/starting-a-project/) and [GitHub community profiles](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/about-community-profiles-for-public-repositories) | License, participation rules, private reports and issue forms live in the repository. |
| [OpenSSF criteria](https://www.bestpractices.dev/en/criteria) and [GitHub Actions guidance](https://docs.github.com/en/actions/reference/security/secure-use) | Install and API docs, reproducible tests, read-only CI, pinned actions and dependency monitoring. |

These are design references. No certification or affiliation is claimed.
