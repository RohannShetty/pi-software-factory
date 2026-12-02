# References

Every upstream tool, skill, package, and research source this project depends on
or borrows from. Links are grouped by what they actually do here.

## Runtime and package plumbing

| What | Link | Used for |
|---|---|---|
| Pi | https://pi.dev/ | The coding-agent host |
| Pi docs | https://github.com/earendil-works/pi/tree/main/packages/coding-agent | Extension API, commands, tools, skills |
| Pi package catalog | https://pi.dev/packages | Package format and discovery |
| Pi models | https://github.com/earendil-works/pi/tree/main/packages/coding-agent/docs/models.md | Provider/model registry |
| TypeBox | https://github.com/sinclairzx81/typebox | `factory_state` tool schema |
| jiti | https://github.com/unjs/jiti | Loading the TypeScript extension and tests |

The package itself is a Pi package, not a fork:

- GitHub: https://github.com/RohannShetty/pi-software-factory
- npm: https://www.npmjs.com/package/pi-software-factory-gated
- Releases: https://github.com/RohannShetty/pi-software-factory/releases

## Pi packages and skills

| What | Link | Used for |
|---|---|---|
| `pi-subagents` | https://pi.dev/packages?name=pi-subagents | Reference for isolated subagents; the independent reviewer uses a fresh `pi -p` process instead |
| `@alexlikevibe/pi-jev` | https://www.npmjs.com/package/@alexlikevibe/pi-jev | Reference for calling Jev from Pi |
| `ego-browser` skill | https://lite.ego.app/ | Real-browser verification |
| `pi-lens` | https://www.npmjs.com/package/pi-lens | LSP diagnostics in the Pi UI |
| `pi-web-access` | https://www.npmjs.com/package/pi-web-access | Web search/fetch in Pi |

`pi-subagents` is not a package dependency. The factory currently calls the host
extension if it is installed. The independent gate will use a fresh Pi subprocess
instead of relying on same-session model switching.

## Matt Pocock skills

Source: https://github.com/mattpocock/skills

- Vendored commit: `fe3b143d813e0d9f0b22531e4e4c5f239745d643`
- License: MIT, copyright Matt Pocock
- Provenance: `skills/vendor/mattpocock/VENDORED.json`
- Update: `/factory update` or `node scripts/update-vendor.mjs --apply`

Specific skills used:

| Skill | Link | Used for |
|---|---|---|
| `software-factory` | https://github.com/mattpocock/skills/tree/main/skills/in-progress/software-factory | Canonical factory vocabulary |
| `grill-with-docs` | https://github.com/mattpocock/skills/tree/main/skills/engineering/grill-with-docs | Spec interviews + glossary/ADR |
| `grilling` | https://github.com/mattpocock/skills/tree/main/skills/productivity/grilling | Shared interview primitive |
| `domain-modeling` | https://github.com/mattpocock/skills/tree/main/skills/engineering/domain-modeling | Glossary/ADR formats |
| `tdd` | https://github.com/mattpocock/skills/tree/main/skills/engineering/tdd | Red/green discipline |
| `code-review` | https://github.com/mattpocock/skills/tree/main/skills/engineering/code-review | Optional manual independent review |
| `retro` | https://github.com/mattpocock/skills/tree/main/skills/engineering/retro | Retrospective |
| `to-spec` | https://github.com/mattpocock/skills/tree/main/skills/engineering/to-spec | Spec contracts |
| `to-tickets` | https://github.com/mattpocock/skills/tree/main/skills/engineering/to-tickets | Ticket slicing |
| `triage` | https://github.com/mattpocock/skills/tree/main/skills/engineering/triage | Bug/report triage |
| `diagnosing-bugs` | https://github.com/mattpocock/skills/tree/main/skills/engineering/diagnosing-bugs | Reproduce before fixing |
| `pr` | https://github.com/mattpocock/skills/tree/main/skills/engineering/pr | PR shape |
| `implement` | https://github.com/mattpocock/skills/tree/main/skills/engineering/implement | Build discipline |
| `codebase-design` | https://github.com/mattpocock/skills/tree/main/skills/engineering/codebase-design | Seam/module vocabulary |
| `writing-for-agents` | https://github.com/mattpocock/skills/tree/main/skills/productivity/writing-for-agents | Agent-facing docs |
| `handoff` | https://github.com/mattpocock/skills/tree/main/skills/productivity/handoff | Session handoff |
| `loop-me` | https://github.com/mattpocock/skills/tree/main/skills/in-progress/loop-me | Recurring workflow design |

## TypeSafe Jev

| What | Link | Used for |
|---|---|---|
| TypeSafe | https://typesafe.ai/ | Company/model |
| Introduction | https://docs.typesafe.ai/introduction | AI primitives: typed questions over a state, no text generation |
| System One concept | https://docs.typesafe.ai/concepts/system-one | `state` + typed `questions` |
| Coding agents guide | https://docs.typesafe.ai/introduction/coding-agents | Agent integration |
| Launch post | https://typesafe.ai/blog/introducing-system-one-models-and-jev | Model behavior and caveats |
| Jev 1.14 notes | https://typesafe.ai/blog/jev-1-14 | Latest model version and limits |

Our client is in `lib/jev.js`. Supported profiles are TypeSafe (Pi `typesafe`
credential) and OpenCode Go (Pi `opencode-go` credential; OpenCode's System One
endpoint). `opencode-zen` is a legacy alias. The corrected Vercel endpoint is
code-only and never auto-detected. The client sends `POST /systemone` with
`state` and typed `choice`/`score`/`noul` questions.

TypeSafe’s own guidance is to ask **atomic** questions and compose the answers in
code, not one broad “judge everything” question. Our review/browser gates are
still broad; decomposing them into independent questions is a future improvement.
The docs also expose `confidence` per answer; v0.5.0 records it and offers an
optional fail-closed floor (`gateOnLowConfidence` + `minConfidence`).

## ego(lite)

- Product: https://lite.ego.app/
- Windows install: `C:\Program Files\Citro Labs\ego lite\Application\*\ego-browser.exe`
- Skill: `ego-browser` in the Pi skill catalog
- Used for: real-browser evidence at the VERIFY gate

## Andrej Karpathy

| What | Link | Used for |
|---|---|---|
| “Software Is Changing (Again)” — Software 3.0 | https://www.youtube.com/watch?v=LCEmiRjPEtQ | The framing that natural language is a programming layer and the harness is the runtime |
| LLM Wiki pattern (community implementation) | https://github.com/Astro-Han/karpathy-llm-wiki | Durable, cited knowledge base pattern |
| LLM Wiki desktop implementation | https://github.com/nashsu/llm_wiki | Another concrete implementation of the pattern |

The project does not copy Karpathy code. It borrows two ideas: the harness/runtime
framing and the “compile sources into a maintained knowledge base” pattern used by
`GLOSSARY.md`, ADRs, and `CONSTRAINTS.md`.

## Software-factory research and practice

| What | Link | Used for |
|---|---|---|
| Greenfield & Short, *Software Factories* (Wiley, 2004) | https://www.softwarefactories.com/TheBook.html | Historical software-factory definition: patterns, models, frameworks, tools for a domain |
| Anthropic, *Harness design for long-running apps* | https://www.anthropic.com/engineering/harness-design-long-running-apps | Planner/generator/evaluator, structured handoffs, harness design |
| Anthropic, *Building effective agents* | https://www.anthropic.com/research/building-effective-agents | Start simple; add complexity only when needed |
| Cognition, *Don't Build Multi-Agents* | https://cognition.ai/blog/dont-build-multi-agents | Why parallel agents need isolated context and clear boundaries |
| Pragmatic Engineer, *What is loop engineering?* | https://newsletter.pragmaticengineer.com/p/what-is-loop-engineering | Loop vs graph, verification and orchestration |
| Thoughtworks, agent-only build experiment | https://martinfowler.com/rachels-ramblings/good-devs-wary.html | Evidence that agent-only builds still need human judgment |
| AI Builder Club, *Graph vs Loop* | https://www.aibuilderclub.com/blog/graph-engineering-ai-agents | Calm version: most tasks are loops; graphs only when one loop is not enough |
| Eigent, *Graph Engineering for AI Agents* | https://www.eigent.ai/blog/graph-engineering-ai-agents | Graphs of loops need anchors; otherwise echo chambers |

## The two articles that started the graph discussion

- https://x.com/k1rallik/status/2122355711414038533
- https://x.com/6AW0RON0k/status/2127790992392585441

Our assessment is in `docs/ROADMAP.md`. The short version: the mechanics are
useful, the “loops are dead” framing is not.

## Audit sources

- `docs/AGY-AUDIT-BRIEF.md` — the brief AGY audited
- `docs/AGY-AUDIT.md` — the first independent audit (AGY 1.5.22, Gemini 4 Hydrogen)
- `docs/AGY-AUDIT-BRIEF-2.md` — the v0.4.0/plan audit brief
- `docs/AGY-AUDIT-2.md` — the second audit and v0.4.1 response
- `docs/AGY-AUDIT-BRIEF-3.md` — the v0.5.1/next-release audit brief
- `docs/AGY-AUDIT-3.md` — the third audit and v0.5.2 findings
- `docs/AGY-AUDIT-3-RESPONSE.md` — accept/reject table and v0.5.2 plan
- `docs/AUDIT.md` — package self-audit and remediation status
- `docs/EVIDENCE.md` — live runs and measurements
