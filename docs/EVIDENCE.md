# Evidence: v0.1 actually ran

## 1. Unit and integration suite

```text
$ cd D:/github_softwares/pi-software-factory && npm test
tests 27
pass 27
fail 0
```

Covers state transitions, edit gates, tamper detection, Jev request/response
shape, manifest/skill integrity, command/input registration, and a full loop on
the sandbox using only the tool.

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

## 5. Known stopping point

A third run, with Jev enabled, reached REVIEW and stopped after launching an async
review subagent. The gate was correct: no review artifact meant no advance. The
kickoff now tells the agent to run `code-review` synchronously and not leave
async subagents running. This remains a v0.2 improvement.
