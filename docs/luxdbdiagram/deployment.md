# Deploying LuxDBDiagram

LuxDBDiagram is a static web app: nginx serves the built files, and every diagram lives in the
visitor's own browser (IndexedDB). There is no database. The only backend part is the optional
GitHub service (see "GitHub service" below), which holds the only app secrets.

## Where it runs

| Part | Value |
| --- | --- |
| Image | `ghcr.io/luxforge-ltd/luxdbdiagram:<version>`, built on joyeuse, private (see below) |
| Platform | LuxRail (1.0.18 since 2026-12-02), control plane on Dreadnaught (VM 107), console `https://luxrail.luxforge.dev` behind Access. VM 105 (`10.10.180.5`) is now an agent host only, so point the CLI at the console rather than its old saved default |
| OpenRail project | `luxdbdiagram`, environment `production` |
| App service | `web`: the image above (set by digest, see "Update to a new version"), port 80, custom domain `luxdbdiagram.luxforge.dev` (its only domain), private name `web.internal`, pulled with the registry credential `GHCR`, memory reservation 64 MB |
| GitHub service (optional) | `github`: image `ghcr.io/luxforge-ltd/luxdbdiagram-github:<version>` (set by digest), port 8080, private name `github.internal`, memory reservation 96 MB; `web` reaches it through `GITHUB_PROXY_URL` (see "GitHub service" below). Deployed 2026-11-26 with the GitHub App `luxdbdiag` |
| Cloudflare | the shared edge tunnel on Astraea, which hands every `luxforge.dev` name to the nginx proxy manager there (`luxhome-proxy`); Access app with the shared policy `admin-only-access` on `luxdbdiagram.luxforge.dev` |
| nginx (Astraea) | proxy host for `luxdbdiagram.luxforge.dev` forwards to the `luxrail_ingress` upstream and passes the Host header through; redirection hosts send `dbdiagram.luxforge.dev`, `schema.luxforge.dev` and `web-su0o.luxforge.dev` to `https://luxdbdiagram.luxforge.dev` with a 301 that keeps path and query |
| Internet name | `https://luxdbdiagram.luxforge.dev`, behind Cloudflare Access; the only address that serves the app |
| LAN name | `luxdbdiagram.home.luxforge.dev` is not set up: it would be LuxHome internal DNS and proxy work |

Since 2026-11-30 the app has no tunnel of its own: one Cloudflare tunnel lands on the nginx proxy
manager on Astraea, which reaches LuxRail's ingress over plain HTTP on port 80 (LuxRail's `edgeFrom`
setting trusts that range). Since 2026-12-02 LuxRail allows chosen names under its base domain
(`luxforge.dev`) as custom domains, through the install setting `customUnderBaseDomain`, so
`luxdbdiagram.luxforge.dev` is a custom domain on `web` and nginx passes it through unchanged. The
generated name `web-su0o.luxforge.dev` was removed from the service; its redirection host stays so old
links still land on the app. Back up the proxy's `database.sqlite` before changing it, and change it
on Astraea's own admin address. Diagrams are kept in the visitor's browser per address, which is why
the other names redirect rather than serve the app.

## Build and publish the image (joyeuse)

The image hides ChartDB Cloud prompts and turns off ChartDB's analytics by default, at build time
and in `/config.js`. Never pass `VITE_OPENAI_API_KEY` or `OPENAI_API_KEY`: the app would hand the
key to every visitor.

```powershell
docker build -t ghcr.io/luxforge-ltd/luxdbdiagram:<version> .
docker push ghcr.io/luxforge-ltd/luxdbdiagram:<version>
```

Pushing needs a GitHub login with the `write:packages` scope:

```powershell
gh auth refresh -h github.com -s write:packages
gh auth token | docker login ghcr.io -u (gh api user --jq .login) --password-stdin
```

The package stays private: GitHub links it to this repository through the image's source label and
does not allow a package linked to a fork to be made public. OpenRail pulls it with the install's
registry credential `GHCR` (server `ghcr.io`, a classic GitHub token with only `read:packages`,
created by the operator, who also renews it before it expires).

## OpenRail (OpenRail CLI on VM 105)

The OpenRail CLI (`5050`) runs on the VM over SSH (`ssh ben@10.10.180.5`). Log it in once with a
device code, which the operator approves in a browser signed in to the console; the token stays in
`~/.config/openrail` on the VM:

```bash
5050 login --browserless http://127.0.0.1:5050
# approve at https://openrail.luxforge.dev/cli-auth?code=<code>
```

On 2026-11-26 the install was upgraded to v1.0.4, which renames OpenRail to LuxRail: the CLI is
also called `luxrail`, and `5050` still works. The upgraded CLI no longer finds the login saved in
`~/.config/openrail` and answers "You are not logged in", although the token there still works.
Point it at that login with `export LUXRAIL_CONFIG=~/.config/openrail/config.json` before running
it. `seal-var.py` and `web-deployments.py` read the login from that file, so keep it there until
they are updated, rather than logging in again.

Create the project (once), from a directory the CLI links to it:

```bash
mkdir -p ~/deploy/luxdbdiagram && cd ~/deploy/luxdbdiagram
5050 init -n luxdbdiagram -y
5050 add --image ghcr.io/luxforge-ltd/luxdbdiagram:<version> -y
5050 service rename web -s luxdbdiagram -y
5050 environment edit --service-config web source.registryCredential <id of the GHCR credential> -y
5050 environment edit --service-config web deploy.memoryReservationMb 64 -y
```

OpenRail sets aside 256 MB on the host for each replica unless `deploy.memoryReservationMb` (or a
memory limit) says otherwise, and during an update the old and new replicas run side by side. nginx
serving the app uses about 5 MB, so `web` reserves 64 MB, the least OpenRail accepts; with the
default, an update can wait with "Pending: no capacity" on a host whose memory is mostly reserved
but unused. It can still happen with 64 MB when other projects fill the host (see "When an update
waits with "Pending: no capacity"" below).

A service uses a registry credential only when its `source.registryCredential` names the
credential's id (Settings > Registry credentials, or `GET /api/v1/registry-credentials`); OpenRail
does not match credentials by server. Without it the deploy fails with "The registry refused
access". Leave nothing staged when you finish.

## Publish through nginx (Astraea)

The shared edge tunnel already sends every `luxforge.dev` name to the nginx proxy manager on
Astraea, so publishing needs no Cloudflare tunnel change. In the proxy manager, on Astraea's own
admin address and after a dated copy of its `database.sqlite`:

1. A proxy host for `luxdbdiagram.luxforge.dev`, listening on port 80 (TLS ends at Cloudflare),
   forwarding to the `luxrail_ingress` upstream with `X-Forwarded-Proto https` and the Host header
   passed through (`Host $host`).
2. Redirection hosts for `dbdiagram.luxforge.dev`, `schema.luxforge.dev` and the old generated name
   `web-su0o.luxforge.dev`,
   each `return 301 https://luxdbdiagram.luxforge.dev$request_uri`.
3. A Cloudflare Access app on `luxdbdiagram.luxforge.dev` with the policy `admin-only-access`.

In LuxRail, `luxdbdiagram.luxforge.dev` is a custom domain on `web` (port 80). It is accepted
because the install sets `customUnderBaseDomain`; without that setting LuxRail refuses names under
its base domain. Remove any generated domain from `web`, so the app has one address.

## Check

- Anonymous: `/`, `/config.js` and any deep link answer 302 to `*.cloudflareaccess.com`.
- Signed in through Access: the editor loads, `/config.js` shows `DISABLE_ANALYTICS: "true"` and
  `HIDE_CHARTDB_CLOUD: "true"`, and no request goes to `cdn.usefathom.com`.
- The header's GitHub button opens `LuxForge-ltd/LuxDBDiagram` (the AGPL source offer).
- Inside the project: `wget -qO- http://web.internal/config.js` from the `web` container
  (`sudo docker exec` on the VM) answers with the flags above.

## Update to a new version

Build and push the new tag on joyeuse; `docker push` ends by printing the image's digest. Then on
the VM, set the image by that digest, so the service names exactly the build that runs:

```bash
cd ~/deploy/luxdbdiagram
5050 environment edit --service-config web source.image ghcr.io/luxforge-ltd/luxdbdiagram@sha256:<digest> -y
5050 service list
```

Wait until `web` is `online` before changing anything else on the service. While a deployment is
still pending, a change to other settings (for example `deploy.*`) starts a new deployment that
reuses the active deployment's image, so the old version comes back although the service shows the
new image. If that happens, set `source.image` again to a different reference to the same build
(the digest form instead of the tag, or the other way round): a change of image makes OpenRail fetch
it again. Check what runs from inside the project (see Check above): the page title is
"LuxForge Database Diagrams built on ChartDB".

The tunnel, Access and DNS do not change.

### When an update waits with "Pending: no capacity"

An update starts the new replica before it stops the old one: OpenRail always starts at least one
new replica first and has no stop-first mode. The host therefore needs room for a second 64 MB
reservation while the old version runs. On `openrail-trial` most other projects' services keep the
default 256 MB, so the host can be full by reservation while much of its memory is unused; on
2026-11-26 the 0.0.19 update waited with "Needs 64 MB; the largest free host has 36 MB." The old
version keeps serving, and the new deployment fails after 10 minutes.

`web` cannot reserve less than 64 MB. Choose one of these, the first if there is time:

1. Make room: ask the owners of other projects on the host to lower their reservations, then
   deploy again. Do not change other projects' services.
2. Stop the old version first. While the new deployment is still waiting, remove `web`'s active
   deployment: its reservation is freed and the waiting deployment starts. The site is unavailable
   until the new replica passes its health check, under a minute on 2026-11-26. `web` holds no
   data, so nothing is lost; never do this to a service that holds data.

For the second, use [web-deployments.py](web-deployments.py): copy it to `~/deploy/luxdbdiagram` on
the VM and run it from there. Without arguments it lists `web`'s latest deployments and the staged
changes and changes nothing:

```bash
python3 web-deployments.py
python3 web-deployments.py --remove-active <id of the active deployment>
```

It removes a deployment only when that deployment is `web`'s active one and another `web`
deployment is waiting (`DEPLOYING`). It uses OpenRail's API with the CLI's login, as on 2026-11-26.
The CLI's `down` command ("Remove the active deployment") may do the same, but has not been tried
while another deployment waits. Then check what runs (see Check above).

### A refused change stays staged

When OpenRail refuses a change at commit (for example a memory reservation under 64 MB), the change
stays staged. Until it is discarded, the next commit of the environment would fail on it, and
`seal-var.py` (for other services) and the publish command refuse to run. `python3 web-deployments.py`
lists the staged changes; discard one with:

```bash
python3 web-deployments.py --discard <id of the change>
```

The discard uses OpenRail's `DELETE /api/v1/environments/<environment>/changes/<change>`. It was
first run on 2026-11-26, to discard a refused 32 MB reservation on `web`; nothing was redeployed.

## GitHub service (optional)

The `github` service lets the app open a folder of a GitHub repository and commit changed DBML files
to a working branch (see "A GitHub repository" in [architecture.md](architecture.md)). It runs in the
same OpenRail project and is reached only through `web`'s nginx at `/api/github/`, so it sits behind
the same Cloudflare Access app with no route, DNS name or tunnel change.

### The GitHub App (operator)

Create it under the organisation: <https://github.com/organizations/LuxForge-ltd/settings/apps/new>.

| Setting | Value |
| --- | --- |
| GitHub App name | for example `LuxDBDiag LuxForge` (must be unique on GitHub) |
| Homepage URL | `https://luxdbdiagram.luxforge.dev` |
| Callback URL (some versions of the form label it Redirect URL) | `https://luxdbdiagram.luxforge.dev/api/github/callback` |
| Expire user authorization tokens | on |
| Request user authorization (OAuth) during installation | off |
| Enable Device Flow | off |
| Webhook | Active off |
| Repository permissions | Contents: Read and write; Pull requests: Read and write; Metadata: Read-only (set automatically) |
| Organization and account permissions | none |
| Where can this GitHub App be installed? | Only on this account |

Then generate a client secret (no private key is needed). Install the App with **Only select
repositories**, choosing the repositories the app may open (for example `Grassroots-Admin-Portal`).
Note the App's client ID and URL name (the part after `github.com/apps/`).

Copy the Access application's audience (AUD) tag from Cloudflare Zero Trust, Access, Applications,
`luxdbdiagram`. It is not secret. If the dashboard does not show it, sign in to
`https://luxdbdiagram.luxforge.dev`, open the browser's developer console there and run:

```js
(() => { const c = (document.cookie.match(/CF_Authorization=([^;]+)/) || [])[1] || prompt('Paste the CF_Authorization cookie value'); return JSON.parse(atob(c.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aud; })()
```

If the cookie cannot be read from the page, the snippet asks for its value: copy it from the
developer tools (Application, Cookies). The snippet prints only the `aud` claim. The cookie itself
is a sign-in token: never paste it anywhere else.

### Build and add the service

On joyeuse:

```powershell
docker build -t ghcr.io/luxforge-ltd/luxdbdiagram-github:<version> -f services/github/Dockerfile services/github
docker push ghcr.io/luxforge-ltd/luxdbdiagram-github:<version>
```

On the VM (`cd ~/deploy/luxdbdiagram`):

```bash
5050 add --image ghcr.io/luxforge-ltd/luxdbdiagram-github@sha256:<digest> -y
5050 service rename github -s luxdbdiagram-github -y
5050 environment edit --service-config github source.registryCredential <id of the GHCR credential> -y
5050 environment edit --service-config github deploy.memoryReservationMb 96 -y
5050 environment edit --service-config github deploy.healthcheckPath /api/github/health -y
5050 variables set -s github PUBLIC_URL=https://luxdbdiagram.luxforge.dev \
  ACCESS_TEAM_DOMAIN=<team>.cloudflareaccess.com ACCESS_AUD=<AUD tag> \
  GITHUB_CLIENT_ID=<client ID> GITHUB_APP_SLUG=<App URL name> -y
head -c 32 /dev/urandom | base64 | python3 seal-var.py github SESSION_KEY
5050 variables set -s web GITHUB_PROXY_URL=http://github.internal:8080 -y
```

The two secrets are sealed. The CLI's `variables set` stores plain variables, so they go in with
[seal-var.py](seal-var.py): copy it to `~/deploy/luxdbdiagram` on the VM and run it from there. It
uses the CLI's login to save the variable as sealed through OpenRail's API, then commits and deploys
the change. It refuses to run while other services have staged changes, and
`python3 seal-var.py --check SERVICE NAME` checks everything without changing anything.

The operator seals the client secret themselves: `python3 seal-var.py github GITHUB_CLIENT_SECRET`,
then paste the secret at the hidden prompt and press Enter. It never appears on screen or in shell
history. `SESSION_KEY` is generated on the VM and never shown; changing it signs everyone out of
GitHub. Wait for each service to be `online` before the next change (see "Update to a new version").

Until every setting is present the service runs and `/api/github/status` lists what is missing.
`ALLOW_WITHOUT_ACCESS=true` switches the Access check off and is for local development only.

### Check the GitHub service

- Inside the project: `wget -qO- http://github.internal:8080/api/github/health` from the `web`
  container answers `{"ok":true}`; `wget -qO- http://web.internal/config.js` shows
  `GITHUB_REPOS: "true"`.
- Without an Access token the service refuses everything but `health`:
  `wget -qO- http://github.internal:8080/api/github/status` answers 403.
- Signed in through Access: `https://luxdbdiagram.luxforge.dev/api/github/status` shows
  `"configured":true`.

### Remove the GitHub service

Delete the `web` variable `GITHUB_PROXY_URL` (the app hides its GitHub features), delete the
`github` service, and uninstall or delete the GitHub App.

## Remove

1. Remove the proxy host and the three redirection hosts from the nginx proxy manager on Astraea,
   and the Access app.
2. Delete the OpenRail project `luxdbdiagram`, and the registry credential `GHCR` if nothing else
   uses it.
3. Optionally delete the package versions on GitHub and revoke the `read:packages` token.

Diagrams are kept in each browser, per address: removing the site does not delete them, and
diagrams made at another address (for example a local dev server) do not appear here. Export them
as JSON or DBML to move them.
