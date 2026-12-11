# Guide eval 2026-12-02T21-08-19

Draft claude-sonnet-5-5, checker claude-opus-5-5, quote overlap 1.

| Guide | Result | Detail |
| --- | --- | --- |
| nespresso | skipped | no task matching /descal/i on this manual. Its tasks: Clean the Coffee Outlet | Clean the Machine | Set the Cup Support  |
| lg-washer | pass | ready, rounds 2, steps 8/11, recall 73%, order ok, numbers 0/0; 31s, $0.257 |
| hood | skipped | no task matching /(mesh|grease|hood|aluminum).*filter/i on this manual. Its tasks: Mount the Hood | Install Recirculatin |
| neg-blender | skipped | page 7 has 0 characters of text: no_text_layer |
| neg-purifier | FAIL | ready (want not_needed); 18s, $0.159 |

Total model cost: $0.42
