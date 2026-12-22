# E2E tests

Cypress end-to-end tests for the Rancher AI UI extension, built on
[`@rancher/cypress`](https://www.npmjs.com/package/@rancher/cypress).

- [Layout](#layout)
- [Run locally](#run-locally)
- [Environment variables](#environment-variables)
- [CI](#ci)

## Layout

```
cypress/
├── e2e/
│   ├── groups.json          # spec groups, one CI job each (see CI)
│   ├── blueprints/          # test fixtures
│   ├── po/                  # page objects
│   └── tests/
│       ├── setup/           # first login and Rancher configuration, run first
│       ├── features/        # feature specs
│       └── global-ui/       # screenshot suite (`yarn screenshots:ui-tools`), not run by `yarn e2e`
└── support/                 # custom commands (Rancher API, AI service, LLM mock...)
```

All specs share one Rancher instance, one AI agent, one LLM mock queue and the `admin` user, so they
run one after another and can't run in parallel against the same instance.

## Run locally

#### Install Rancher

Two setups are available:

```bash
# Docker - a single all-in-one container, serving the UI from `yarn dev`. Handy for local development.
./.github/scripts/install-rancher-docker.sh

# Helm on k3s - Rancher installed on a real k3s cluster, serving its own dashboard with the
# extension developer-loaded into it (same-origin, no dev proxy). This is what CI runs.
./.github/scripts/install-rancher-helm.sh
```

Both write a kubeconfig for the cluster to `./kubeconfig.yaml`.

The Helm setup takes the Rancher chart channel and the k3s version as parameters, both defaulting
to `latest`:

```bash
# Usage: install-rancher-helm.sh [VERSION] [CATTLE_SERVER_URL] [CATTLE_BOOTSTRAP_PASSWORD] \
#                                [RANCHER_CHART_CHANNEL] [K3S_VERSION]
./.github/scripts/install-rancher-helm.sh head https://127.0.0.1.sslip.io password release-2.15 v1.36.1+k3s1
```

With the Helm setup, the extension is loaded from a local catalog server rather than `yarn dev`:

```bash
yarn build-pkg rancher-ai-ui
./.github/scripts/start-extension-server.sh          # serve-pkgs on :8080
./.github/scripts/register-extension.sh 8080 ./kubeconfig.yaml
```

#### Install AI Agent chart

This will install the AI Agent Helm chart into your Kubernetes cluster.
The LLM is configured to use a mock service for testing purposes.

```bash
./.github/scripts/deploy-rancher-ai.sh $YOUR_KUBECONFIG_PATH
```

#### Launch UI in dev mode

Only needed for the Docker setup - with the Helm setup Rancher serves the UI itself.

```bash
API=https://your-rancher yarn dev
```

#### Launch Cypress

On a new Rancher instance, run the setup spec once first. Besides the first login, it marks the
release welcome modal as read for `admin`, otherwise the modal covers the home page in every spec:

```bash
CATTLE_BOOTSTRAP_PASSWORD=${bootstrap-password} yarn cypress:run --spec "cypress/e2e/tests/setup/**/*.spec.ts"
```

Then, on an already initialized instance:

```bash
# Launch Cypress dashboard - interactive mode
TEST_SKIP=setup,global-ui TEST_PASSWORD=${rancher-password} KUBECONFIG_PATH=$YOUR_KUBECONFIG_PATH yarn cypress:open

# Run Cypress tests in background
TEST_SKIP=setup,global-ui TEST_PASSWORD=${rancher-password} KUBECONFIG_PATH=$YOUR_KUBECONFIG_PATH yarn cypress:run

# Run a single CI group (see CI)
TEST_SKIP=setup,global-ui TEST_PASSWORD=${rancher-password} KUBECONFIG_PATH=$YOUR_KUBECONFIG_PATH \
  yarn cypress:run --spec "$(jq -r '.groups.chat | join(",")' cypress/e2e/groups.json)"
```

## Environment variables

- `API`, the address of your Rancher instance.
- `TEST_USERNAME`, default `admin`.
- `TEST_PASSWORD`, user password or custom during first Rancher run.
- `CATTLE_BOOTSTRAP_PASSWORD`, initialization password.
- `TEST_BASE_URL`, Rancher UI URL. Default `https://localhost:8005` (`yarn dev`); with the Helm
  setup point it at Rancher's own dashboard, e.g. `https://127.0.0.1.sslip.io/dashboard`.
- `KUBECONFIG_PATH`, path to a kubeconfig with direct access to the cluster. The AI service
  install/uninstall commands use it instead of Rancher's `generateKubeconfig` action, which is
  required for `helm uninstall` to actually tear the agent down. Optional - falls back to
  `generateKubeconfig` when unset.
- `TEST_SKIP=setup,global-ui`, avoid to execute bootstrap setup tests for already initialized Rancher instances and global UI tests, it has to be toggled in case of new instances

These variables are read by `cypress.config.ts` and the `@rancher/cypress` base config. Tests read
non-sensitive values with `Cypress.expose()` (e.g. `Cypress.expose('username')`, `Cypress.expose('kubeconfig')`)
and secrets with `cy.env()` (e.g. `cy.env(['password'])`).

## CI

The `Tests` workflow ([`tests.yaml`](../.github/workflows/tests.yaml)) splits the specs into groups
and runs one job per group in parallel. Each job installs its own k3s, Rancher, AI agent and
extension through the [`e2e-tests`](../.github/actions/e2e-tests/action.yaml) action, so jobs share
nothing. In each job the setup spec runs first, then the group's specs.

#### Groups

Groups are defined in [`groups.json`](e2e/groups.json). `groups` maps each group name to the spec
globs it runs; `specs` and `exclude` say which spec files must be in a group (see Group check).

```json
{
  "specs": "cypress/e2e/tests/**/*.spec.ts",
  "exclude": [
    "cypress/e2e/tests/setup/**",
    "cypress/e2e/tests/global-ui/**"
  ],
  "groups": {
    "chat": [
      "cypress/e2e/tests/features/chat/chat.spec.ts"
    ],
    "chat-message-misc": [
      "cypress/e2e/tests/features/chat/chat-*.spec.ts",
      "cypress/e2e/tests/features/message/**/*.spec.ts"
    ]
  }
}
```

- To add a spec, make sure one group's globs match it. A new folder needs a new glob.
- To add a group, add a key: CI creates a job named `e2e (<group>)` for it, with no workflow change.
- Keep groups roughly the same duration: the slowest group sets the total run time.

#### Group check

Before any e2e job starts, [`test-groups.sh`](../.github/scripts/test-groups.sh) checks that every
file matched by `specs` (and not by `exclude`) is in exactly one group. `setup` runs first in every
job and `global-ui` is the screenshot suite, so neither is grouped. A spec in no
group would never run in CI, and a spec in two groups would run twice. Either case shows a
warning on the spec and fails the `read-e2e-groups` job, so no e2e job starts. Run it locally (it
works with the bash 3.2 shipped with macOS, and needs `jq`) with:

```bash
./.github/scripts/test-groups.sh cypress/e2e/groups.json
```

The nightly `Compatibility` workflow doesn't use the groups: it runs the whole suite in a single job
per Rancher version.

#### Retries

Inside a job, Cypress retries a failing test twice (3 attempts in all). On top of that, when a `Tests`
run fails only because some e2e groups couldn't install k3s, Rancher or the AI agent (their `Run e2e
tests` step failed), [`retry-e2e-groups.yaml`](../.github/workflows/retry-e2e-groups.yaml) re-runs
those group jobs, each on a fresh runner, up to 3 attempts in total. It doesn't retry when a spec
failed (the `Check test results` step of a group failed), so a flaky spec isn't hidden by a
re-run, nor when any other job (unit tests, lint, group check) failed. The decision is made by
[`retry-failed-jobs.sh`](../.github/scripts/retry-failed-jobs.sh), which takes the job name prefix
and the tests step name as arguments.
