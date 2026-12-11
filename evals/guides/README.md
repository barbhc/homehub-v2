# Guide eval

Regenerates the three hand-written reference guides from their manuals with
the production pipeline, and scores them. Also asks for two simple tasks that
should come back "not needed". Spec: `docs/guides-technical-spec.md`, "Guide eval".

```bash
(cd firebase/functions && npm ci)          # the pipeline lives in the functions workspace
npm run eval:guides                        # all five, real model calls
npm run eval:guides -- --only=nespresso    # one guide
npm run eval:guides -- --overlap=0.9       # quotes may match 90% of their words, not 100%
npm run eval:guides -- --draft-model=claude-opus-5-5
```

Needs `ANTHROPIC_API_KEY` and `GOOGLE_APPLICATION_CREDENTIALS`, read the same
way as the manual-parser eval (`.env` or the environment). It reads one task
template, item and manual per guide from the live project and never writes
there. PDFs come from the manual-parser eval's `.pdf-cache/`.

## What runs

`firebase/functions/src/guides/buildDraft.ts`, the loop the worker runs:
draft (Sonnet 5.5), check 1 in code (every quote on its cited page, every
number the page's number), check 2 by a second model (Opus 5.5) on meaning,
one redraft with the failures named. A guide that fails either check twice is
not published, and scores zero.

## What is scored (`score.ts`, unit-tested in `npm test`)

| Measure | Pass |
| --- | --- |
| Published (both checks passed) | required |
| Manual recall: the reference steps the manual supports, matched by title (`titleSimilarity`, the one matcher) | 70% or more |
| Recall over all reference steps, the website's and video's too | shown, not gated |
| Matched steps in the reference's order | required |
| The reference's manual numbers (hold times, amounts, timers) present | 80% or more |
| Cautions present when the reference has them | required |
| Simple tasks come back "not needed" | required |

The references were written by hand from the manual AND the maker's website
and video, so a manual-only guide can miss a step or a number that only the
website has. Those steps are shown in the overall recall but not held against
the guide (2026-12-02: the LG washer missed only LG-website steps and scored
64% overall). The per-guide JSON in `runs/` lists the unmatched steps and
missing numbers, so a miss can be read and judged rather than trusted.

## The gate

A change to `shared/guides/guidePrompt.ts`, the tool schemas, or the models
goes through this eval before any functions deploy (the same rule as
non-negotiable 5), and the PR states the scores and the measured cost.
