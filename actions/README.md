# SendMQ GitHub Actions

Official GitHub Actions for triggering SendMQ jobs/webhooks and syncing declarative `sendmq.yaml` configurations in CI/CD.

## 1. Sync `sendmq.yaml` on PR & Push (`actions/sync`)

Preview changes on pull requests (`mode: diff`) and apply automatically on merge to `main` (`mode: apply`):

```yaml
name: SendMQ Sync
on:
  pull_request:
    paths: ["sendmq.yaml"]
  push:
    branches: [main]
    paths: ["sendmq.yaml"]

jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: lelianto/sendmq-integrations/actions/sync@v0.1.0
        env:
          APP_BASE_URL: ${{ vars.APP_BASE_URL }}
        with:
          api-key: ${{ secrets.SENDMQ_API_KEY }}
          config-env: APP_BASE_URL
          file: sendmq.yaml
          mode: ${{ github.event_name == 'push' && 'apply' || 'diff' }}
```

Set the `api-url` workflow input or `SENDMQ_API_URL` when using a different SendMQ instance. The action chooses the API origin from the workflow configuration and defaults to `https://sendmq.com`.

List variables the checked-out config may interpolate in `config-env`. Grant this access only to values that the config is authorized to send to its delivery targets. Use read-only credentials for pull request previews and apply only from a trusted revision.

## 2. Trigger an Idempotent Job or Webhook After Deploy (`actions/trigger-job`)

```yaml
- name: Warm cache via SendMQ
  uses: lelianto/sendmq-integrations/actions/trigger-job@v0.1.0
  with:
    api-key: ${{ secrets.SENDMQ_API_KEY }}
    mode: job
    url: https://api.example.com/internal/warm-cache
    method: POST
    body: '{"sha":"${{ github.sha }}"}'
    max-attempts: "5"
```

Or publish a signed webhook event:

```yaml
- name: Publish deploy.succeeded webhook
  uses: lelianto/sendmq-integrations/actions/trigger-job@v0.1.0
  with:
    api-key: ${{ secrets.SENDMQ_API_KEY }}
    mode: webhook
    event-type: deploy.succeeded
    payload: '{"sha":"${{ github.sha }}","env":"production"}'
```

`Idempotency-Key` is automatically set to `${GITHUB_REPOSITORY}:${GITHUB_RUN_ID}:${GITHUB_RUN_ATTEMPT}:${GITHUB_JOB}` unless you override `idempotency-key`.
