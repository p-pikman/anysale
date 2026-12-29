# Contributing to anysale

Small fixes, documentation, tests, translations and reports with a reproducible example are welcome in English or Russian. Start with the [local preview](README.md#try-it-locally). Read the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through [the private channel](SECURITY.md).

## Pick a change

- For a bug, describe the user action, what you expected and what happened. Include the commit, OS and Node version. Use fictional data.
- For a new provider, schema change or behavior that sends anything externally, discuss the design in an issue before a large implementation.
- Useful starting points are [the architecture map](docs/architecture.md), [HTTP examples](docs/api.md) and [agent contracts](docs/agents.md).

## Run the checks

The mail tests use OpenSSL to generate a one-day certificate in a temporary directory. Install OpenSSL on PATH or use Git for Windows with its bundled OpenSSL. No external mailbox or model key is needed.

Use the Node version from [`.nvmrc`](.nvmrc) and run these commands from the repository root.

```sh
npm ci
npm run check
npm run format:check
npm test
npm run build
```

`npm run format` writes formatting changes. `npm run check` checks source syntax, selected sensitive patterns, paths, links, license and lockfile origin. It cannot catch every secret. Review the diff yourself. For a single test file run `node --test tests/config.test.mjs`.

### Full integration test

Start with a **separate, empty PostgreSQL 17 database** named `anysale_test` on loopback. The suite creates its own schema, writes sample data, tests deletions and refuses an occupied schema. It does not load your live `.env`. Use a disposable database for every run. Do not point it at a personal workspace.

The following POSIX shell example uses a temporary container. Its published port is limited to loopback. Run `npm run build` first.

```sh
docker run --rm -d --name anysale-test-db -p 127.0.0.1:55432:5432 \
  -e POSTGRES_DB=anysale_test -e POSTGRES_USER=fixture \
  -e POSTGRES_PASSWORD=local-only postgres:17-alpine
npx playwright install chromium --only-shell
docker exec anysale-test-db pg_isready -U fixture -d anysale_test
NODE_ENV=test PGHOST=127.0.0.1 PGPORT=55432 PGUSER=fixture \
  PGPASSWORD=local-only SALE_DB=anysale_test npm run test:integration
docker stop anysale-test-db
```

PowerShell users can set the same variables with `$env:NAME = 'value'` in an isolated terminal. The suite starts the app on port 5223 and creates private temporary test files. It exercises Chromium on desktop and mobile layouts, mocked mail, provider routing, isolation, duplicate prevention, planner events, archives and destructive confirmations. Provider endpoint validation may resolve example.org through DNS. No personal API keys are needed. See [CI](.github/workflows/ci.yml) for Linux prerequisites.

## Submit a pull request

1. Fork, create a focused branch, and add or update tests. Cover the failure case.
2. Keep credentials, actual messages, user photos, customer addresses and local deployment files out of Git. Use reserved example domains.
3. For an interface change, include a screenshot of synthetic data and verify narrow screens. For persistent changes, describe upgrades and rollback.
4. Run checks and `git diff --check`. Describe the behavior, limitations and commands you actually ran.

Contributions are made under [Apache-2.0](LICENSE). Only submit work you have permission to share. Preserve existing attributions. Maintainers can follow the [release checklist](docs/maintainers.md).
