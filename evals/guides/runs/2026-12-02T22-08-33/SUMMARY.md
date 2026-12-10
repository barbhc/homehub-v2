# Guide eval 2026-12-02T22-08-33

Draft claude-sonnet-5-5, checker claude-opus-5-5, quote overlap 1.

| Guide | Result | Detail |
| --- | --- | --- |
| nespresso | pass | nespresso-vertuo, task from the reference (no live task): ready, rounds 1, steps 14/14, manual steps matched 14/14 (100%), all 100%, order ok, numbers 5/6; 26s, $0.259 |
| lg-washer | pass | washer-lg: ready, rounds 1, steps 8/11, manual steps matched 5/5 (100%), all 73%, order ok, numbers 0/0; 23s, $0.228 |
| hood | FAIL | range-hood-zline, task from the reference (no live task): ready, rounds 1, steps 7/8, manual steps matched 6/7 (86%), all 75%, order WRONG, numbers 2/2; 22s, $0.187 |
| neg-blender | pass | blender-kitchenaid: not_needed (want not_needed); 2s, $0.060 |
| neg-purifier | pass | air-purifier-coway: not_needed (want not_needed); 3s, $0.083 |

Total model cost: $0.82
