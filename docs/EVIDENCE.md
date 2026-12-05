# Evidence: v0.2 actually ran

## 1. Unit and integration suite

```text
$ cd D:/github_softwares/pi-software-factory && npm test
tests 44
pass 44
fail 0
```

Covers state transitions, edit gates, tamper detection, config layering, Jev
request/response shape, structured review/retro gates, screenshot magic bytes,
manifest/skill integrity, command registration, and a full loop on the sandbox
using only the tool.

## 2. Live Jev call (TypeSafe profile)

```json
{
  "profile": "typesafe",
  "model": "jev-latest",
  "hasKey": true,
  "ok": true,
  "answers": {
    "ok": {
      "type": "choice",
      "choice": "yes",
      "confidence": 0.24,
      "probabilities": { "yes": 0.62, "no": 0.38 }
    }
  }
}
```

## 3. Live Pi RPC run

Command shape:

```text
pi -e D:\github_softwares\pi-software-factory --mode rpc \
  --model opencode-go/deepseek-v4.1-flash --thinking low --no-mcp
prompt: /factory fix cart total ignores quantity
```

Result:

```text
response: prompt handled
user message: the generated kickoff, not the raw /factory text
tools: factory_state x7, edit x1, write x2, bash x2, read x5, ls x3, ctx_execute x2
stage: DONE
state: signed
history: TRIAGE -> SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE
sandbox tests after: 2 pass, 0 fail
```

## 4. What the first live attempt exposed

The first attempt ran without the extension loading correctly. The model treated
`/factory fix ...` as plain text, fixed the bug, and hand-wrote
`.factory/state.json` with invented stage names. That is exactly the slop the
harness is meant to stop.

Two fixes followed:

1. The kickoff is delivered as a real turn through the registered command, not a
   fire-and-forget message during command handling.
2. `.factory/state.json` is now HMAC-signed, direct writes are blocked in `edit`,
   `write`, and `bash`, and an invalid signature blocks every transition.

A second live RPC run then used `factory_state` seven times and reached DONE with
a signed state file.

## 5. ego(lite) live verification

The Windows install was found even though `ego-browser` is not on PATH:

```text
ego-browser 0.6.4.23
  chromium 158.0.8127.89
```

A real ego Space opened the sandbox app, took a snapshot, and captured a
screenshot:

```text
taskSpaceId: 1
page: p1
shot: D:/github_softwares/factory-sandbox/.factory/evidence/ego.png
bytes: 10,496
magic: PNG
snapshot: "Total: $7", "Expected $10, got $7."
```

`validateBrowserEvidence` accepts that file and rejects a text file renamed to
`.png`.

## 6. Strict gates, live run

After the review gate became structured and the review stage stopped using async
subagents:

```text
model: opencode-go/deepseek-v4.1-flash
tools: factory_state x7, edit x2, write x2, bash x8, read x5, ls x1
stage: DONE
state: signed
history: TRIAGE -> SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE
review: verdict PASS
retro: root cause + prevention recorded
elapsed: 119s
```

## 7. Known stopping point (resolved)

An earlier run reached REVIEW and stalled after launching an async review
subagent. The gate was correct — no review artifact, no advance — but it was a
bad user experience. The package now ships `factory-review`, an in-turn review
that does not spawn subagents, and the live run above completes without it.

## 8. v0.3 live run

After adding `/factory init`, follow-up tickets, and UI detection:

```text
model: opencode-go/deepseek-v4.1-flash
tools: factory_state x7, edit x2, write x2, bash x5, read x5, ls x3, find x1
stage: DONE
state: signed
review: Verdict PASS, followUps []
elapsed: 142s
```

The retro gate now parses `Root cause:` and `Prevention:` from the artifact into
state, so the evidence summary is populated even when the tool call omits those
fields.

## 9. v0.4.0 live run

After the AGY fixes:

```text
model: opencode-go/deepseek-v4.1-flash
tools: factory_state x7, edit x2, write x2, read x6, ls x4, bash x2, find x1
stage: DONE
state: signed
baseSha: captured
fixAttempts: 0
changedFiles: src/cart.js, test/cart.test.js
elapsed: 76s
```

The baseline diff and retry cap did not break the happy path. The zero-test and
Jev payload paths are covered by unit tests; the retry cap and `/factory replan`
are covered by the host integration test.

## 10. v0.4.1 live run

After the AGY audit #2 correctness patch:

```text
model: opencode-go/deepseek-v4.1-flash
tools: factory_state x6, edit x2, write x2, read x6, bash x3, ls x1, find x1, grep x1
stage: DONE
state: signed
planVersion: 1
fixAttempts: 0
changedFiles: src/cart.js, test/cart.test.js
elapsed: 70s
```

The stricter browser/VERIFY, Jev-choice, git, and test-output paths did not block
the happy path.

## 11. v0.5.0 live run and independent reviewer

After the decomposition, risk tiers, and independent gate:

```text
model: opencode-go/deepseek-v4.1-flash
tools: factory_state x7, read x7, edit x1, write x2, ls x4, bash x1, find x1
stage: DONE
state: signed
risk: contained
planVersion: 1
changedFiles: src/cart.js
elapsed: 60.6s
```

Fresh-process reviewer smoke test:

```text
entry: C:/Users/$hetty/.pi/agent/bin/pi-launcher.js
model: opencode-go/deepseek-v4.1-flash
args: -p ... --model ... --no-mcp --no-extensions --no-session --tools read,bash
result: {"ok":true,"decision":{"verdict":"PASS","blocking":[],"notes":"smoke"}}
```

The reviewer is a separate OS process with a scrubbed brief, not the worker
calling `pi.setModel` in the same session.

## 12. Jev stack validation (TypeSafe + OpenCode Go)

Pi's auth store contains `typesafe` and `opencode-go` credentials. The client now
reads both directly; no third-party gateway credential is involved.

```text
resolveJevConfig({})                    -> typesafe / jev-latest / hasKey=true
resolveJevConfig({profile:"opencode-go"}) -> opencode-go / jev-1.13-free / hasKey=true

askJev(typesafe)    -> ok=true, choice=yes, confidence=0.62
askJev(opencode-go) -> ok=true, choice=yes, confidence=0.74
```

The OpenCode request used `https://opencode.ai/inference/systemone/v1/systemone`
with the Pi `opencode-go` key; the TypeSafe request used
`https://api.typesafe.ai/v1/systemone` with the Pi `typesafe` key. Both returned
HTTP 200 and real typed answers. The supported profiles remain TypeSafe and
OpenCode Go.

## 13. v0.5.2 provider recheck

Used Node 26.14.0 and passed an empty environment object to `resolveJevConfig`
with each explicit supported profile, so the credentials came from Pi auth.
The probe reports only the model, presence of a key, HTTP status and typed
answers. It does not print headers or raw responses.

```bash
node --input-type=module <<'JS'
import { askJev, choiceQuestion, noulQuestion, resolveJevConfig } from './lib/jev.js';
for (const profile of ['typesafe', 'opencode-go']) {
  const config = resolveJevConfig({}, { profile });
  let httpStatus = null;
  const result = await askJev({
    config,
    state: { items: 2, price: 3, total: 6 },
    questions: {
      consistent: choiceQuestion('Does total equal items times price?', ['yes', 'no']),
      evidence: noulQuestion('Does total equal 6?'),
    },
    fetchImpl: async (...args) => {
      const response = await fetch(...args);
      httpStatus = response.status;
      return response;
    },
  });
  const { consistent, evidence } = result.answers ?? {};
  console.log(JSON.stringify({ profile, model: config.model, hasKey: Boolean(config.apiKey),
    ok: result.ok, httpStatus, choice: consistent?.choice ?? null,
    confidence: consistent?.confidence ?? null, noul: evidence?.noul ?? null }));
  if (!result.ok || consistent?.choice !== 'yes' || !(evidence?.noul > 0.5)) process.exitCode = 1;
}
JS
```

Observed results (the live harness ran the two independent calls concurrently):

```text
{"profile":"typesafe","model":"jev-latest","hasKey":true,"ok":true,"httpStatus":200,"choice":"yes","confidence":1,"noul":1}
{"profile":"opencode-go","model":"jev-1.13-free","hasKey":true,"ok":true,"httpStatus":200,"choice":"yes","confidence":1,"noul":0.99}
```

## 14. Audited pre-release candidate `b70e097`

Three independent Windows checkouts with isolated home and Pi directories ran
`npm ci`, `npm test`, `npm run typecheck`, `npm pack --dry-run`, and
`git status --short`. In the sequential matrix, Node 22.23.5, 24.23.0, and
26.14.0 each exited 0 on every command: 99 tests, 99 passed, 0 failed, 0
skipped, 112 package files, and clean status. Pack inspection found no state,
secret, log, or session artifacts. The earlier concurrent Node 26 run failed
once while collecting Git evidence; it passed alone and in a fresh checkout.
The cause of that intermittent failure was not confirmed.

Real Pi RPC sessions loaded the candidate extension explicitly and exercised
the generated Git fixtures. Contained `T-mx7e1ym1` and wide `T-mx7e74ef`
recorded red, green, verification, review, and retro, then returned `DONE`
through `factory_state status`. The wide ticket used different targeted and
full-suite commands and returned `Independent review: PASS`.

A local checkout install with `pi install <checkout> -l` in an isolated Pi
environment produced one package registration and exactly one `factory`
command. `/factory doctor` returned `state: none`, `jev: MISSING (profile auto)`,
and `constraints: 0/30`. This is the pre-tag install proof.

See [AGY-AUDIT-4-RESPONSE.md](AGY-AUDIT-4-RESPONSE.md) for the initial FAIL,
the fix and independent high-blocker PASS. The 99 tests above apply only to
this pre-release candidate.

## 15. Released v0.5.2

- `git ls-remote origin refs/tags/v0.5.2 'refs/tags/v0.5.2^{}'` returned
  annotated tag `09e8acb3da684516ffc601739067c886cb097a5f` and peeled commit
  `2feb30d5e71a20f29c7d7228ffc5163396699c9f`.
- `gh run view 47090012824 --json jobs` confirmed [CI](https://github.com/RohannShetty/pi-software-factory/actions/runs/47090012824)
  passed on Node 22, 24, and 26 at that commit, including `npm run typecheck`.
  The CI test log reports 100 tests, 100 passed, 0 failed, 0 skipped.
- [Release run 47090206307](https://github.com/RohannShetty/pi-software-factory/actions/runs/47090206307)
  succeeded. `gh release view v0.5.2` confirmed the [public release](https://github.com/RohannShetty/pi-software-factory/releases/tag/v0.5.2)
  is neither a draft nor a prerelease. The downloaded asset
  `pi-software-factory-gated-0.5.2.tgz` matched the GitHub asset digest:
  `sha256:3ae18c21b47b2a37177cfb13472f9387cb56a227115c114d73771794c0bdac70`.
- In a new Pi agent directory and empty project, Pi 1.8.0 accepted
  `pi install git:github.com/RohannShetty/pi-software-factory@v0.5.2`.
  `pi list` showed one package, `git rev-parse HEAD` in the installed checkout
  returned the peeled tag commit, and Pi RPC `get_commands` returned one `factory`
  command. This proves the Git-tag install, not a tarball install.

## 16. v0.5.3 release candidate

- Candidate code commit: `5d3d60cf7d08d49a99e0965f189589a1ce2cadc3`; audited
  documentation HEAD `63f188faa10435daf7ab635ebc41ea3dc930e069`.
- Version: `0.5.3`; package/lock/README/QUICKSTART/RELEASING/CHANGELOG/issue
  template agree.
- Local: `npm test` 115/115 pass, 0 skipped; `npm run typecheck` clean.
- Hosted CI runs `47569616269` (code) and `47569714956` (docs HEAD) passed on
  Node 22, 24, and 26.
- Security/correctness: Pi path aliases, parent-directory grep, custom secret
  direct/parent/relative shell paths, tracked-diff redaction, artifact freshness,
  stale-FAIL review ordering, safe state read, and downstream evidence clearing
  have regression coverage.
- Package: 119 files, 695.7 kB unpacked. The repository-local CRLF pack was
  235,923 bytes; the published asset is the LF-normalized 234,243-byte archive
  with SHA-256 `6f824c0171c2170b161a2c3299f8c605970b4736020a727d5863719ebf8f572c`.
- UI: compact widget renders at widths 0/24/32/40/60/80/100; status/detail
  messages are filtered from model context; doctor/init/setup/update/settings no
  longer stack clipped widgets.
- The v0.5.2 tag remains unchanged. No npm publish exists.

## 17. v0.5.3 released

- Annotated tag `v0.5.3`: object `96a46a46c02cd1617b914a9eccac87fbf1c5c338`,
  peeled commit `63f188faa10435daf7ab635ebc41ea3dc930e069`.
- GitHub release: `https://github.com/RohannShetty/pi-software-factory/releases/tag/v0.5.3`.
- Asset `pi-software-factory-gated-0.5.3.tgz` (ID `838294916`), 234,243 bytes;
  GitHub asset digest and an independent download both report
  `sha256:6f824c0171c2170b161a2c3299f8c605970b4736020a727d5863719ebf8f572c`.
- Independent read-only release review returned PASS at `63f188f`; it verified
  the stale-FAIL freshness ordering, Quickstart pin, exact-HEAD CI, 119-file
  package, widget matrix, state invariants, and documentation limits.
- Install channel: `pi install git:github.com/RohannShetty/pi-software-factory@v0.5.3`
  or the release tarball. npm publishing remains unsupported.
