# Guide eval 2026-12-02T21-11-20

Draft claude-sonnet-5-5, checker claude-opus-5-5, quote overlap 1.

| Guide | Result | Detail |
| --- | --- | --- |
| nespresso | pass | nespresso-vertuo, task from the reference (no live task): ready, rounds 1, steps 14/14, recall 100%, order ok, numbers 5/6; 28s, $0.173 |
| lg-washer | FAIL | washer-lg: ready, rounds 2, steps 8/11, recall 64%, order ok, numbers 0/0; 32s, $0.264 |
| hood | FAIL | range-hood-zline, task from the reference (no live task): not_needed, rounds 1, steps 0/8, recall 0%, order ok, numbers 0/2; 4s, $0.057 |
| neg-blender | pass | blender-kitchenaid: not_needed (want not_needed); 4s, $0.060 |
| neg-purifier | pass | air-purifier-coway: not_needed (want not_needed); 3s, $0.082 |

Total model cost: $0.64
