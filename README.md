# Codeowner Plus

[日本語](docs/JA/README.md) | [Español](docs/ES/README.md) | [简体中文](docs/CN/README.md) | [한국어](docs/KO/README.md) | [Deutsch](docs/DE/README.md)

A GitHub Action that preserves code owner reviews and selects additional reviewers without duplicates. By default, it targets one code owner and two additional reviewers, excluding the PR author.

Written in TypeScript, with compiled JavaScript included. Calling workflows do not need to check out code or install dependencies.

> This action has not been released yet. Replace `example-org` and `<full-commit-sha>` below with the repository owner and the full SHA of a verified commit. No version tags have been published yet.

## Usage

```yaml
name: Assign reviewers
on:
  pull_request_target:
    types: [opened, ready_for_review]

permissions: {}

concurrency:
  group: codeowner-plus-${{ github.event.pull_request.number }}
  cancel-in-progress: false

jobs:
  assign:
    if: ${{ !github.event.pull_request.draft }}
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: example-org/codeowner-plus-action@<full-commit-sha>
        id: reviewers
        with:
          code-owner-reviewers: example-owner-a, example-owner-b
          reviewers: example-reviewer-a, example-reviewer-b, example-owner-a
          additional-reviewer-count: "2"
```

When using `pull_request_target`, do not check out or execute code from the PR. This action only uses event data and the GitHub API. Define candidates and settings in a trusted workflow; do not derive them from PR descriptions or other external input.

## Specifying code owners

Provide at least one of the following. If both are supplied, their candidates are combined.

- `code-owner-reviewers`: Code owner candidate usernames.
- `code-owner-team`: A team in `example-org/example-team` format. Members are fetched through the API.

This action does not parse CODEOWNERS patterns or determine ownership for each changed file. You must keep the configured candidates aligned with the code owners of the affected files. When using a team, we recommend listing that team itself in CODEOWNERS.

Team lookup requires permission to read organization members. Do not assume the default `GITHUB_TOKEN` can access team membership. If needed, supply a GitHub App token through `token` with Pull requests write permission for the repository and Members read permission for the organization. Supplying a username list does not require team lookup. Reviewer collaborator lookup uses repository Metadata read permission for GitHub App and fine-grained tokens. Results are cached per user for the duration of a run.

## Selection modes

### native (default)

Waits for a configured code owner to have a review request or a qualifying submitted review. If an owner has only submitted a trusted `COMMENTED` review and no request remains, the action first waits for native assignment until `wait-seconds` expires, then re-requests that owner only as a fallback. It then randomly fills missing additional slots without duplicating existing reviewers. A request to someone outside the configured owner pool does not count as code owner assignment.

The intended setup is a team listed in CODEOWNERS with GitHub team auto assignment configured to select one member. That team setting also affects other repositories using the same team. This action does not modify team settings or branch approval requirements.

If enough eligible code owners are not assigned, for example because all members are Busy, the action fails when the wait expires without adding review requests.

### direct

With `mode: direct`, the action selects missing code owners from the configured pool, then selects additional reviewers. It does not wait for GitHub assignment.

This mode also preserves existing requests. It does not reduce requests that GitHub has sent to multiple individual CODEOWNERS to just one person. GitHub's rules still determine whether code owner approval requirements are satisfied. This mode does not check Busy status or whether candidates have contributed commits to the PR.

## Reruns and existing reviews

- Existing review requests are never removed or replaced.
- Reviews with `OWNER`, `MEMBER`, or `COLLABORATOR` association are trusted. For other associations, repository collaborator lookup confirms access: HTTP 204 includes the review, HTTP 404 excludes it, and other API failures stop the run before requests are sent. This also covers private organization memberships without trusting all external contributors. `APPROVED` and `CHANGES_REQUESTED` count toward both the owner and total targets; `COMMENTED` counts only toward the total. Comment-only owners can be re-requested in either mode. `DISMISSED`, `PENDING`, and bot reviews do not count.
- The PR author and existing reviewers are excluded. Usernames are deduplicated without regard to case.
- Counts specify a minimum number of code owners and a target total. The default is three people, including at least one code owner. The additional candidate pool may include other code owners.
- Manually added reviewers count toward the total. Existing reviewers above the target are preserved.
- Manual removals are not recorded. A removed user may be selected again on a rerun.
- Serialize runs with `concurrency`, as shown in the example. This does not fully prevent simultaneous changes by other actions or people.
- Draft and closed PRs are skipped based on the latest state fetched from the API.

## Inputs

Separate usernames with commas, whitespace, or newlines. A leading `@` is optional.

| Input                       | Default        | Description                                                       |
| --------------------------- | -------------- | ----------------------------------------------------------------- |
| `token`                     | `github.token` | API access token                                                  |
| `code-owner-reviewers`      | None           | Code owner candidates; a list or a team is required               |
| `code-owner-team`           | None           | A team in the same organization as the repository                 |
| `reviewers`                 | None           | Additional candidates; optional when the additional count is zero |
| `code-owner-count`          | `1`            | Minimum number of code owners                                     |
| `additional-reviewer-count` | `2`            | Number of additional reviewer slots                               |
| `mode`                      | `native`       | `native` or `direct`                                              |
| `wait-seconds`              | `60`           | Native assignment wait, from 0 to 300 seconds                     |
| `dry-run`                   | `false`        | If `true`, output the plan without sending requests               |

The target total must not exceed 15 people. Insufficient candidates, API errors, and timeouts cause the action to fail. Insufficient candidates are detected before review requests are sent.

## Outputs

| Output                 | Description                                                                                   |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `code-owner-reviewers` | JSON array of all recognized or newly selected code owners, including those above the minimum |
| `additional-reviewers` | JSON array of additional reviewers newly selected in this run                                 |
| `requested-reviewers`  | JSON array of new review requests; planned requests in dry-run mode                           |
| `status`               | `requested`, `planned`, `unchanged`, or `skipped`                                             |

Outputs contain reviewer usernames. The action's normal logs show only counts and status, without tokens or API response bodies.

## Development

Use Node.js 24 or later and the pnpm version specified by `packageManager` in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm run lint:ci
pnpm run check
pnpm test
pnpm run build
```

Biome handles formatting and linting. Run `pnpm run format` to format code, or `pnpm run lint:fix` to format and apply available fixes.

Source files in `src/` and tests are written in TypeScript. `dist/` contains the published JavaScript: rebuild it after changes and commit it alongside the source. There are no external package dependencies at runtime. CI checks formatting, lint, types, tests, the build, and differences in the published JavaScript.

Tests mock the API and do not send real review requests. Before the first release, verify native assignment, GitHub App permissions, and PRs from forks and bots in a test repository.

## License

MIT. See [LICENSE](LICENSE).
