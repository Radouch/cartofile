# Contributing to CartoFile

Thank you for your interest. Bug reports, ideas and pull requests are all welcome.

## Reporting a problem or an idea

Open an [issue](https://github.com/Radouch/cartofile/issues/new/choose). For a bug, please include the browser,
what you expected, what happened, and if possible the configuration files that show the problem. For security
problems, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## Changing the code

1. Open an issue first for anything larger than a small fix, so we can agree on the direction.
2. Create a branch from the latest `main`.
3. Install and run the project:

   ```bash
   npm ci
   npm run dev
   ```

4. Add or update tests for what you change. Before you open a pull request, run:

   ```bash
   npm run test:run
   npm run typecheck
   npm run build
   ```

5. For changes to the map interface, check the result in a browser at desktop and mobile widths.
6. Open a pull request that explains what changed and why, and link the issue.

Please keep pull requests focused on one change. New dependencies need a short explanation of why they are needed.
[AGENTS.md](AGENTS.md) describes the architecture rules that apply to every change.

## License of contributions

CartoFile is licensed under the [Mozilla Public License 2.0](LICENSE). By submitting a pull request, you agree
that your contribution is licensed under the same license.
