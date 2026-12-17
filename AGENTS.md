## Agent skills

### Branching & pull requests

Never commit feature or fix work directly to `main`. Always branch from `main` (e.g., `feat/<issue>-<slug>` or `fix/<issue>-<slug>`), commit implementation and review fixes on the branch, push it, and open a GitHub PR into `main` (linking the originating issue, e.g., `Closes #<n>`).

### Issue tracker

Issues and specs are tracked in GitHub Issues (`xchrisbailey/dent`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-label triage vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.
