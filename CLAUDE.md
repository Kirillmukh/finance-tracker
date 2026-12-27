@AGENTS.md

Regression coverage for the edit-modal date/time buttons lives in `tests/transactions.test.js`. Keep their behavior consistent with the add form and run `npm test` after changing the markup or event handlers. Vitest 5 constructor and mock-cleanup conventions are documented in the Testing section of `AGENTS.md`.

Period arrows and swipes share one transition. Keep the selected range consistent across the list, total, chart and filtered export. See the period navigation notes in `AGENTS.md` and regression tests in `tests/transactions.test.js`, `tests/utils.test.js` and `tests/chart.test.js`. Run `npm test` after changing period navigation.
