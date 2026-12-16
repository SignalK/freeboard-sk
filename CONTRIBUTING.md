# Contributing to Freeboard-SK

Freeboard-SK is an Open Source project and contributions are welcome. Contributions
are made via Pull Requests on the [GitHub repository](https://github.com/SignalK/freeboard-sk).

_**Working on your first Pull Request?**_ Learn how from this free series:
[How to Contribute to an Open Source Project on GitHub](https://egghead.io/series/how-to-contribute-to-an-open-source-project-on-github).

## Detailed guidelines

[`AGENTS.md`](AGENTS.md) holds the detailed coding, commit, and PR guidelines.
It's written primarily as explicit guardrails for AI coding assistants, but the
content is equally relevant to human contributors — code-quality principles, the
build/test workflow, contribution standards, and hard-won project knowledge. Don't
worry if some instructions seem very specific; as a human, use your judgment — the
spirit matters more than the letter.

## Running the development server

Freeboard-SK is an [Angular](https://angular.dev/) app. Installing the Angular CLI
globally is recommended: `npm i -g @angular/cli@latest`.

1. Clone the repository and install dependencies:
   ```sh
   git clone https://github.com/SignalK/freeboard-sk
   cd freeboard-sk
   npm i
   ```
2. Start the dev server and open `http://localhost:4200`:
   ```sh
   npm start
   ```
   The app reloads as you edit source files.

The dev server proxies the Signal K server at `http://localhost:3000`, so the app
and the server share an origin and a sign-in lasts across reloads. To target another
server, set `SK_SERVER` (`SK_SERVER=http://boat.local:3000 npm start`). To run a local
Signal K server to develop against, see
[`docs/signalk/local-dev-environment.md`](docs/signalk/local-dev-environment.md).

To build for release: `npm run build:prod` (webapp → `public/`, helper plugin →
`plugin/`). See the README for details.

## Submitting a Pull Request

Before you open a PR (full detail in [`AGENTS.md`](AGENTS.md)):

> **As you work each phase — coding, testing, building — skim the matching section
> of [`docs/freeboard/DEV-LESSONS-LEARNED.md`](docs/freeboard/DEV-LESSONS-LEARNED.md)
> first.** It records non-obvious, repo-specific traps that cost earlier
> contributors real time (a hung `ng build`, a single-spec run that won't resolve
> path aliases, a JSON import that bloats the bundle). Reading the relevant section
> up front is the cheapest way to avoid re-discovering them.

1. [Fork](https://help.github.com/articles/fork-a-repo/) the repo and branch from
   the latest `master`: `git checkout -b my-fix-branch master`.
2. **One logical change per PR.** Split unrelated work into separate PRs — if the
   changes would be two changelog entries, they're two PRs.
3. **Do not change version numbers** — maintainers handle versioning at release.
4. Add or extend tests for new behaviour, and run them:
   ```sh
   npm run format
   npm run lint         # CI runs ESLint as its own gate
   npm run build:all
   npm run test:ci      # runs tests once and exits (not `npm test`, which watches)
   ```
5. Commit with `type(scope): subject` messages (imperative, present tense).
   **Keep your individual commits — don't squash the branch into one before you
   open the PR.** Each commit should be a meaningful step, and its message should
   say *why*, not just *what*: that sequence is how a reviewer follows your
   reasoning, and on a contributor PR it is often the only place the reasoning is
   written down at all. Maintainers squash when they merge, so flattening the
   branch yourself gains nothing — and it costs a maintainer the ability to
   reconcile what changed against what was reviewed. Keep every commit, including
   the small ones; don't tidy them away.
6. Push and open the PR.
   - **The title becomes a line in the release notes / App Store Changelog** — make
     it descriptive and user-facing.
   - Keep the description succinct: the motivation (why) and the approach (how), not
     the mechanics (what). If you use AI, **trim the fluff** — maintainers will ask
     if they need more.
   - **Screenshots are for changes whose look matters.** They let a maintainer judge
     how a change looks and fits (layout, clutter, how it reads on a small screen)
     without checking out and building your branch. Add before/after screenshots for
     a new or rearranged layout, a new dialog, or something drawn on the map. Skip
     them when a sentence in *What changes for the user?* says it all — a button
     added beside existing ones, a new label, or a change in behaviour only.
   - **Document the change in the description — but don't edit `features/`.** Fill in
     *What changes for the user?* properly: what they can now do, where the control is,
     what they see. That prose is what the in-app Feature Browser documentation gets
     written from after merge, so it's worth real sentences rather than a restatement of
     the diff.
     The `features/` corpus itself is maintainer-owned. Deciding whether your change
     extends an existing feature or is a new one requires the whole corpus in view — the
     areas overlap, and from inside one PR the only visible option is "new", which is
     usually the wrong answer. Rationale in
     [`docs/freeboard/feature-browser.md`](docs/freeboard/feature-browser.md).
7. [CodeRabbit](https://coderabbit.ai/) reviews automatically — but reviews are
   rate-limited per repository. If it posts a *"Review rate limited … next review
   available in N minutes"* notice instead of a review, it will **not** come back by
   itself: set a timer, and after `N` minutes comment `@coderabbitai review` on the
   PR (repeat if refused again). No PR is merged without a completed review, so
   the PR is not finished until one has run. **Then give every finding an explicit
   disposition — fix it, or reply on the thread explaining why it doesn't apply.**
   Don't leave findings silently unanswered: CodeRabbit learns from rebuttals and
   will stop raising that class of objection on later PRs, and an unanswered thread
   doesn't tell a maintainer whether you disagreed or never saw it. Rebutting is
   fine — being silent isn't. A PR is ready for maintainer review
   once a CodeRabbit review has completed and every finding is disposed of.
   Push your fixes as **new commits** with a plain `git push` — **don't
   force-push.** New commits keep CodeRabbit's re-review incremental and leave
   reviewers a working "changes since last review" view; a force-push destroys
   both, and re-reviews are rate-limited.
   ```sh
   git commit -m "fix(map): guard against a null layer on teardown"
   git push
   ```
   The one routine reason to force-push is rebasing onto a moved `master` — that
   preserves your commits rather than collapsing them:
   ```sh
   git fetch origin && git rebase origin/master
   git push -f
   ```

   **If your PR builds on another unmerged PR,** open it as a draft and, once that
   PR is merged, merge `master` into your branch rather than rebasing (a plain
   `git push`, no force-push). The steps, and why a rebase goes wrong after a
   squash-merge, are in *A PR that builds on another unmerged PR* in
   [`docs/freeboard/DEV-LESSONS-LEARNED.md`](docs/freeboard/DEV-LESSONS-LEARNED.md).
