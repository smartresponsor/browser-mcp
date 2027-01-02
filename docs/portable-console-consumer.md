# Browser MCP as a portable Console atomic consumer

## Ownership

The new Linux `console-consumer` profile is an independent Browser domain runtime.
It consumes the Console MCP protocol using a separate scoped credential, not a
Console checkout, a worker HTTP API, or the Loop consumer key. It owns a
revision-bound semantic inspection operation and its own status, not generic
execution, browser process lifecycle, a scheduler, or an exposed facade.
The legacy MCP server and Playwright worker remain available only in their
existing compatibility/deployed profiles; this change does not cut them over.

The Console side owns the six initial read-only atomic capabilities; the
Browser-domain status distinguishes authenticated contract availability from actual
browser-backend readiness. The inspect operation accepts only an exact target
and isolated/visible session, combines DOM/form capture and rejects revision
drift. No mutation delegation is registered in this profile.

## Product boundary inventory (2027-01-01)

- Legacy worker directly imports Console `visible-browser-session`,
  `grants-browser-session`, `visible-browser-process-lock`,
  `isolated-page-screenshot-policy`, `maintenance-diagnostic-publisher`.
  These are execution/identity/lease authorities, not portable Browser
  domain dependencies. The new domain runtime does not import any of them.
- Legacy Console Web bridge loads Browser-owned schemas from a sibling checkout.
  The portable installation supplies exact, protected, fingerprinted contract
  files (`web-domain-tool-definitions.cjs`, `capability-contract.js`), using
  the locked Zod dependency. Console validates both pins before enabling the
  Browser consumer listener. There is no copied schema implementation.
- Existing local kernel leases, desktop IPC peer UID and browser instance proof
  are host-local security contracts. Cross-machine migration must use a
  Console-owned Desktop adapter with authenticated node identity and local
  lease/visibility proof; do not turn off leases or expose raw CDP over LAN.
- Legacy GOLD absolute paths in `tool/ubuntu-visible-worker-activate.ps1`,
  `tool/web-shared-lease-sign-checkpoint.sh`, Windows startup and Cloudflare
  scripts are not native product installation entry points. They remain
  historical compatibility surfaces, not installed or activated here.
- Native X11/Edge readiness on a Desktop node is separate from authenticated
  Console MCP availability. The Control-to-Desktop execution adapter
  and mutation qualification are separate required steps.

## Native Control installation

Build from the exact Browser MCP commit using the locked package:
`npm --prefix mcp-server ci --ignore-scripts`. Package only `mcp-server/`
including its installed dependencies. Stage a pinned archive and this installer
in a root-controlled directory. Provide an explicit site manifest (see example).
The operator independently provisions the Console browser-consumer key and
listener; the installer copies only that scoped key into the Browser service's
private credential file and generates a separate ingress token.

```sh
sudo python3 -I -B /root/browser-admin/install-console-consumer.py \
  --manifest /root/browser-admin/site.json \
  --archive /root/browser-admin/browser-domain.tar.gz \
  --archive-sha256 "$ARTIFACT_SHA" --source-commit "$SOURCE_SHA" \
  --console-credential /etc/console-mcp/credentials.browser-token
```

The installer creates an immutable runtime, separate non-login service account,
protected site and credential files, and a **disabled, inactive** systemd unit.
Console's protected environment points to the two exact contract paths and
SHA256 pins under the deployed runtime, along with its private Browser-consumer
port and credential. Start only after Console's scoped listener is qualified,
then invoke `read_.browser.domain.status` through the local authenticated MCP
endpoint. A facade, public tunnel, execution activation and legacy cutover are
not part of this profile.

## Qualification

```sh
CONSOLE_MCP_TEST_SOURCE=/path/to/built/console-mcp \
  node mcp-server/src/console-consumer-service.test.mjs
```

This runs a real separate Console process with Browser's canonical definitions,
tests scope/identity and exact revision behavior, and verifies the independent
runtime through MCP. It does not claim browser action availability on a headless
site.

## Named browser nodes
Status and exact inspection accept an optional `nodeId` (e.g. an operator-registered
`desktop`, `jobs`, or `finance`). Browser MCP sends that explicit identity
to Console's atomic router; it never accepts a remote IP, token, or raw CDP
endpoint from a caller. Console owns the protected per-node registry and mutually
authenticated transport. A selected node must return the exact node identity and
a consistent target/revision across DOM and form. On missing nodeId, the old local
Control path is unchanged. A selected remote node accepts only its visible
read-only profile; no implicit fallback or mutation is admitted.

## Qualification fixture action lane (opt-in)
For an operator-provisioned local, pinned qualification page only, the Browser
site may additionally specify `fixtureTestNode` (a registered node ID). Console
must explicitly enable its experimental Browser fixture atomic profile, and
the remote node must have a protected fixture policy. No arbitrary URL,
selector, field value, credential or external submission is admitted by this
lane. The explicit `write.browser.domain.fixture.step` operation performs one
confirmed, revision-bound fill, preview click or local submit, with node
identity checks and no automatic retry. The local fixture prohibits network
connections and external form submission. General browser mutation authority
remains false. Removing the opt-in restores the six-read-tool contract.

For the separately authorized finite Loop qualification cycle, the operator may
also install `loopFixtureCredentialFile` in the protected site. This enables
only the local `/mcp/loop-fixture` route, with independent token and distinct
MCP identity, restricted to the same configured fixture node. The ordinary
external ingress and Console atomic tokens are rejected on that route.

### Viewport and element atomics (Web contract 2.2.0)

The existing external projection derives three new tools from the exact
Console contract: web.page.viewport, web.page.element.inspect, web.page.scroll.
The read tools preserve the shared active page. Scroll is bounded, revision
and target bound, and reports movement or boundary without replay. The
element tool identifies a blocked center hit without removing overlays or
clicking. The native worker implements the scoped DOM primitives only;
no new direct mutation facade or browser launch is introduced.
The existing semantic form-fill receipt supports checkbox/radio/select as
one-field mutations with postcondition verification. The consumer rejects
an old/mismatched native Console catalog rather than silently calling
a different implementation.

### Optional-cookie rejection parity

Console issue #331 already admitted the explicit reject-optional cookie
operation in write.web.page.click. Its earlier Console-local worker also
contained the executable route; the paired Browser repository worker was
missing that route. The deployed worker now ports that implementation:
exact approved URL, target and both revisions; a uniquely labelled native
button in a recognized cookie-only context; a fresh competing-boundary
check; one action with evidence; dismissal and same-target/same-URL
postcondition. Accept-all, generic buttons, selectors, hidden/disabled or
ambiguous controls, and authentication/CAPTCHA/MFA competition remain denied.
No new catalog entry, facade transport or browser ownership is introduced.
The external Browser consumer continues projecting the existing explicit
Console command with cookieConsentAction=reject_optional.

## Node-local document import

The external native Browser projection includes `web.artifact.import`.
It forwards an explicitly approved SHA-256-bound PDF to the selected node's
atomic Console importer. Unlike a form operation, this step needs no page
or browser session; the node ID is mandatory. It returns the node-local
relative artifact reference for the separate revision-bound
`web.form.upload` action. Old native catalogs continue their existing
operations but do not admit file import. Large authenticated requests are
bounded and accepted only for the exact import schema; the regular request
size limit remains in effect otherwise.
