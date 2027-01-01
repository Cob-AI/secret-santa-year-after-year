# Working on the exchange

Start with [the matching example](examples/engine.mjs). One installation serves one group. Check [settings](docs/settings.md) before adding a special case to the code.

## Make a change

1. Describe the user outcome and one example where it fails. Keep actual profiles, private preferences, passwords and installation details out of issues, screenshots and prompts.
2. Add the smallest failing test through the relevant interface. Use fictional names and addresses at `example.org`.
3. Change one behaviour at a time. Check the saved state from a fresh session and verify what a different role can see. For a draw rule, check both a possible and an impossible group and verify the solution independently.
4. Run the checks below. Report the revision, tests, browser coverage, known limitations and how to revert. Review the rendered screens for a UI change. A green run alone cannot show that the controls make sense.

## Choose a check

| Task | Command |
| --- | --- |
| Verify a five-person draw and a late withdrawal with only Node | `node examples/engine.mjs` |
| Build the browser assets and check syntax | `npm run check` |
| Run the Node tests, including the provider adapters | `npm test` |
| Run the full local checks and browser walkthroughs | `npm run ci` |

For the full suite use a Git clone, Node.js 24, npm and Python 3. Run these commands from the repository root in Bash or Zsh. The virtual environment lives outside the checkout.

```sh
npm ci --ignore-scripts --no-audit --no-fund
python3 -m venv ../exchange-review-venv
source ../exchange-review-venv/bin/activate
python3 -m pip install playwright
python3 -m playwright install chromium webkit
npm run ci
```

Inspect the generated screenshots under `artifacts/`. Check a long name, a small screen, the selected reply, saving, dialogs, a stale change, a private reveal and the next season. The browser tests use temporary records. The engine and test suite need no AI calls or live service credentials.

## Find the relevant files

- [Code map and pre-release checks](docs/release.md)
- [Matching priorities and the redraw example](docs/matching.md)
- [Guidance for coding assistants](AGENTS.md)
- [Reporting security issues privately](SECURITY.md#report-a-concern)

Edit the modules in `client/`. The browser build joins them in [this order](client/order.json) with a shared module scope. Generated files in `dist/` will be replaced.

Share a bug report or proposal in [Issues](https://github.com/Cob-AI/secret-santa-year-after-year/issues) using fictional details. Please keep private deployments and personal data out of contributions. The [Sustainable Use License 1.0](LICENSE) covers the project. Please discuss proposed code changes in an issue first so we can agree on how contributions may be used, including in a future hosted service.
