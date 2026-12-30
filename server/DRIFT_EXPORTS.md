# Scheduled drift checks in Main and Community

The worker can poll a trusted HTTPS feed for six configuration types. Microsoft Entra ID also supports a direct Microsoft Graph read. The normal drift schedule and manual retries use the same checks. Enable drift checks for the target before testing.

## Workspace readiness

Open Drift collectors to inspect all six configuration types. The API checks profiles against the most recent successful deployment of each type in this workspace. It reads the local profile and checks the token file format when required. It makes no vendor requests during this inspection. Mount the same files on API and worker nodes to see consistent results. Only a target check tests access and compares observed values. File imports and synthetic lab probes do not count toward configured profiles.

## Connect a target

1. In Sandboxes, open Configuration Assurance Center → Drift collectors. Select a configuration and choose the source under Scheduled checks. Download the collector profile. Downloading a template does not activate a connection.
2. Fill in the seven scope fields from the deployed target. Verify the hostname and tenant independently. Only trusted operators should control the endpoint and credentials. A feed that returns matching data can resolve an incident.
3. Create an operator-owned absolute directory outside uploads and the web root. Grant the worker read access only. Set `VELTRIX_DRIFT_COLLECTOR_DIR` to that directory on every worker and restart the workers.
4. Use the basename `<customerId>.<environmentId>.<canvasId>.<componentId>` for both files. Save the profile with suffix `.json`. Mount the raw bearer token separately with suffix `.token` from the secret manager. Use regular files, rotate credentials before expiry and replace files atomically. Never put credentials in URLs, the canvas or the downloaded profile.
5. Run verification and check Latest target check in a connected workspace. It shows the most recent target for that configuration within your tenant. Verify the environment and target in deployment history before relying on the result. The offline preview shows recorded tests only.

### HTTPS feed

Supply a read-only endpoint specific to the target. The worker performs an authenticated GET. Redirects, query strings, user information and fragments are rejected. The endpoint must independently read the vendor inventory. Do not generate its observations from deployment data.

```json
{
  "appId": "security-onion",
  "configTypeId": "soc-users",
  "customerId": "<tenant>",
  "environmentId": "<environment>",
  "canvasId": "<canvas>",
  "componentId": "<component>",
  "targetHostname": "<hostname>",
  "source": "feed",
  "auth": "bearer",
  "url": "https://collector.example.invalid/targets/example/soc-users"
}
```

Return HTTP 200 with a single JSON object containing the same seven scope fields from appId through targetHostname and these additional fields. The worker attaches the current deployment ID. Replace the sample values. Set `complete` to true only after reading all managed identities.

```json
{
  "observedAt": "<original observation time in UTC ending in Z>",
  "complete": false,
  "items": [{ "email": "operator@example.invalid", "enabled": true }]
}
```

| Configuration | Fields in each item |
| --- | --- |
| cortex-xdr/hash-exceptions | sha256 (64 hex digits), allowlisted, blocklisted (exactly one true) |
| security-onion/firewall-access | group, host, included |
| security-onion/soc-users | email, enabled |
| security-onion/suricata-rules | sid (positive integer), enabled |
| security-onion/zeek-config | logType, enabled |
| microsoft-entra-id/terms-of-use-agreements | displayName, isViewingBeforeAcceptanceRequired, isPerDeviceAcceptanceRequired |

Use JSON booleans for flags. Return at most 500 unique entries, 1 MiB per response, within 12 seconds. Feed pagination is unsupported. The observation must be newer than the deployment and previous check and at most 15 minutes old. Never refresh the timestamp on cached results.

### Direct Microsoft Graph

For Entra agreements only, use `"source": "graph"` and `"auth": "bearer"` and omit the URL. The worker calls `GET https://graph.microsoft.com/v1.0/identityGovernance/termsOfUse/agreements`. Provide a rotating delegated work or school token for the correct tenant with Agreement.Read.All and a supported role such as Security Reader. Application permissions are unsupported. See [Microsoft Graph permissions and roles](https://learn.microsoft.com/en-us/graph/api/termsofusecontainer-list-agreements?view=graph-rest-1.0). The worker follows up to ten pages on the same endpoint within the shared timeout and row limit. Use a scoped feed for a larger inventory.

### Failures and fallback

Absent profiles allow the file import below, if configured. A configured profile takes precedence. A bad credential, invalid scope, incomplete response, missing managed row or stale observation leaves incidents open. Check worker access, timestamps and source completeness before retrying. Browser comparisons do not update incidents.

## RabbitMQ and development diagnostics

Set `VELTRIX_COLLECTOR_AMQP_URL` on each API worker to enable optional notifications. Use an AMQP connection URI from the secret manager and a separate account and virtual host per installation. Grant permission to declare and publish to the queue. Main also uses its existing `RABBITMQ_URL` for deployment status and app events. Redis and BullMQ continue to schedule the pipeline in both editions.

The worker publishes JSON to the durable queue `veltrix.drift.observations`. Messages expire after an hour and the queue holds up to 10,000 messages. A consumer can distinguish `heartbeat`, `lab` and `target` messages by the `kind` field. Each message includes a UTC timestamp and a list of configuration keys and states. Do not route incidents by this stream. It omits tenant and target identities. Publish failures leave database results intact. The next observation or minute check reconnects. Failed messages are not replayed.

Configuration Assurance shows the broker's most recent publisher confirmation. Confirmation means the broker accepted a publish. It does not establish that a downstream consumer processed the message. The activity panel marks confirmations older than 125 seconds stale. The authenticated endpoint `GET /api/sandboxes/collector-runtime` exposes only the broker status and synthetic observations. `GET /api/sandboxes/collector-checks` returns each tenant's latest target checks separately.

### Optional Community Compose broker

Set `VELTRIX_RABBIT_PASSWORD` to a new random URL-safe password before the first start. From the Community root run `docker compose -f docker-compose.yml -f docker-compose.rabbitmq.yml up -d --build`. The broker stays on the Compose network. The worker retries connection on subsequent observations while RabbitMQ starts. An existing broker can instead be configured with `VELTRIX_COLLECTOR_AMQP_URL` in the worker environment.

### Reproduce the HTTPS lab

1. In the apps repository set `VX_LAB_DIR` to a new private absolute path. Run `node scripts/run-collector-lab.mjs` with OpenSSL available. Set `OPENSSL` to an executable path if necessary. The service binds only to loopback and creates separate profiles and bearer tokens under `main` and `community`.
2. For each local API process set `NODE_ENV=development`, `SANDBOX_ENABLED=true`, `VELTRIX_COLLECTOR_LAB=true` and `VELTRIX_DRIFT_COLLECTOR_DIR` to its lab subdirectory. Set `NODE_EXTRA_CA_CERTS` to the generated `lab.crt` before launching Node. The lab certificate expires after 14 days. Use a fresh lab directory to replace it.
3. Open Sandboxes → Configuration Assurance. The six probes run at startup and every minute. Create a file named `simulate-change` in one edition's lab subdirectory to alter its synthetic SOC Users observation. Remove the file to verify recovery on the next read.
4. Stop the lab process and unset lab-specific variables when finished. Never use lab profiles as real deployment targets. The lab uses fixed synthetic identifiers and cannot resolve incidents. To connect a real target follow the profile instructions above.

## Optional file import

1. Pick an absolute directory outside the web root and uploads. Give the trusted collector write access and the Veltrix worker read access only. Treat the collector as an authority for incident resolution. Do not give tenants write access to this directory.
2. Set `VELTRIX_DRIFT_EXPORT_DIR` in the worker environment and restart the worker. The setting selects this source for the six types below. It applies when a collector profile is absent.
3. Under Sandboxes, open Configuration Assurance Center, select Drift collectors and open Use a file import to download a template. Use the latest successful deployment for the canvas and environment. Include the exact tenant, deployment, component and hostname identifiers.
4. Obtain fresh values independently from the vendor. Publish one complete JSON document per target by atomic rename to `<deploymentId>.<componentId>.json`. Use the time the collector read the values in UTC ending in Z. Never refresh the timestamp on previously collected values.
5. Collect after deployment and after each prior check. Publish at least once every 15 minutes while checks are scheduled. A manual retry also needs a new observation. Run a verification and inspect the incident or check error.

## Data contract

| App and configuration | Identity fields | Observed values |
| --- | --- | --- |
| cortex-xdr/hash-exceptions | hash (SHA-256 hex) | list_type of allowlist or blocklist |
| security-onion/firewall-access | group, host | action of include or exclude |
| security-onion/soc-users | email | action of enable or disable |
| security-onion/suricata-rules | sid (positive integer) | action of enable or disable |
| security-onion/zeek-config | logType | action of enable or disable |
| microsoft-entra-id/terms-of-use-agreements | name | viewingBeforeAcceptanceRequired and perDeviceAcceptanceRequired as JSON booleans |

The example is intentionally incomplete. Replace placeholders and example values before publishing. Set `complete` to true only when the independent read succeeded for every deployed identity.

```json
{
  "appId": "security-onion",
  "configTypeId": "soc-users",
  "customerId": "<tenant>",
  "canvasId": "<canvas>",
  "environmentId": "<environment>",
  "deploymentId": "<deployment>",
  "componentId": "<component>",
  "targetHostname": "<hostname>",
  "observedAt": "<UTC timestamp ending in Z>",
  "complete": false,
  "rows": [{ "email": "operator@example.invalid", "action": "enable" }]
}
```

The worker compares managed fields against the frozen deployed version. An independent fresh match can clear the target's drift incident. Unrelated entries are ignored. Absence from an export does not establish deletion. Missing, stale, future, mismatched, malformed or incomplete observations fail the check and leave incidents open. Limits are 1 MiB and 500 unique rows. Exclude credentials, tokens, PDFs and unrelated fields. Manual comparisons stay in the browser and cannot update incidents.

The queue tests use generated files and local authenticated test feeds with simulated values. They verify both incident transitions independently of any connection to a vendor.
