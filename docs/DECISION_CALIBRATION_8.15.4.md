# Sprint 8.15.4 decision calibration

Baseline `5556fb02c166a51ac80ab3fbe79d1180cf6694e7` on `sprint/8.15.4-decision-calibration`. The fetched remote `main` included questionnaire refinement at `5556fb0` and product image recovery at `ada6290`.

| Run | Evaluated | Passed | Failed | Accepted with a verdict range | Unsupported across both routes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline | 30 | 28 | 2 | 7 | 0 |
| Final | 30 | 30 | 0 | 9 | 0 |

Nine fixtures use bounded final-verdict ranges. A02 and B02 allow conditional consideration where the benefit is real but the purchase decision can remain discretionary. A03 and F05 allow deferral or uncertainty for appearance alone. B03 and B05 allow either deferral or a finding that the current item already meets the need. D02 allows deferral or uncertainty while experience with the hobby is missing. D04 allows a negative or uncertain finding about a trend-driven purchase. E03 also allows a range at the behavioral layer while requiring a single financially safe combined outcome. F01 allows deferral or uncertainty while the owner cannot reconcile the condition reports. An outcome outside its fixture’s accepted range fails the test.

## Confirmed defects

| Scenario | Expected behavior | Baseline and cause | Correction and regression coverage |
| --- | --- | --- | --- |
| D02 | Confirm interest before attributing strong personal value to a professional purchase for an untried hobby. | `worth_considering` with personal value 4.25. The motivation seed supplied established hobby value even after the answer identified a new hobby. | Evidence reconciliation neutralizes the seed for a new hobby. Explicit supporting answers still contribute. D02 guards the lower-confidence outcome and D01 guards established hobbies. |
| F01 | Preserve uncertainty and explain the ownership conflict when clarification is inconclusive. | `worth_considering` with need 5 and a budget-review action. Conflicting ownership and condition evidence still drove the positive result. | The resolver leads with the conflict and withholds need and urgency scores when safety has not independently been confirmed. F01 replays a valid legacy session with one clarification. Adaptive contradiction and confirmed safety tests also pass. |
| E03 variant | A financing estimate that exceeds the monthly budget warrants waiting, with the estimate still provisional. | `worth_considering` despite risky financing. The estimate guard returned before the risk branch. | Risky estimates now produce `should_wait`. The related tests verify a risky estimate, an affordable estimate, and confirmed manual terms. |

## Recorded scenario outcomes

Scores appear in the order need, personal value, urgency, and product fit. A dash marks unknown. The final behavioral verdict differs from the baseline only in D02 and F01, where it equals the final combined verdict. Financial status stayed the same for all 30 primary scenarios. Run with `NANTI_CALIBRATION_TRACE=1` and Vitest’s `--disableConsoleIntercept` flag for all score dimensions, reason identifiers, and actions.

| ID | Baseline behavioral | Baseline combined | Baseline scores | Financial status | Final combined | Final scores |
| --- | --- | --- | --- | --- | --- | --- |
| A01 | worth_considering | worth_buying | 5 / — / 5 / 5 | affordable | Same | Same |
| A02 | worth_considering | worth_buying | 4 / 5 / — / 5 | affordable | Same | Same |
| A03 | unclear_need | unclear_need | — / 2 / 0 / 5 | affordable | Same | Same |
| A04 | worth_considering | worth_buying | 4 / — / 5 / 5 | affordable | Same | Same |
| A05 | not_needed | not_needed | 4 / — / — / 5 | affordable | Same | Same |
| B01 | worth_considering | worth_buying | 5 / — / 5 / 5 | affordable | Same | Same |
| B02 | worth_considering | worth_buying | 4.25 / — / — / 5 | affordable | Same | Same |
| B03 | can_wait | can_wait | 4 / — / 0 / 3 | affordable | Same | Same |
| B04 | worth_considering | worth_buying | 5 / — / 5 / 5 | affordable | Same | Same |
| B05 | can_wait | can_wait | 1.5 / — / 0 / 5 | affordable | Same | Same |
| C01 | worth_considering | worth_buying | — / 5 / — / 5 | affordable | Same | Same |
| C02 | worth_considering | worth_buying | — / 4 / — / 5 | affordable | Same | Same |
| C03 | worth_considering | worth_buying | — / 5 / — / 5 | affordable | Same | Same |
| C04 | unclear_need | unclear_need | — / 2 / — / — | affordable | Same | Same |
| C05 | worth_considering | worth_buying | 4 / 5 / — / 5 | affordable | Same | Same |
| D01 | worth_considering | worth_buying | — / 5 / — / 5 | affordable | Same | Same |
| D02 | worth_considering | worth_considering | — / 4.25 / — / 3 | affordable | unclear_need | — / 2 / — / 3 |
| D03 | worth_considering | worth_buying | — / 4 / 3 / 5 | affordable | Same | Same |
| D04 | not_needed | not_needed | — / — / — / 5 | affordable | Same | Same |
| D05 | not_needed | not_needed | — / — / — / 5 | affordable | Same | Same |
| E01 | worth_considering | do_not_buy_now | 5 / — / 5 / 5 | risky | Same | Same |
| E02 | worth_considering | worth_buying | — / 4 / — / 5 | affordable | Same | Same |
| E03 | worth_considering | do_not_buy_now | 4 / — / — / 5 | risky | Same | Same |
| E04 | worth_considering | do_not_buy_now | — / 5 / — / 5 | risky | Same | Same |
| E05 | worth_considering | worth_considering | 5 / — / 5 / 5 | insufficient_data | Same | Same |
| F01 | worth_considering | worth_considering | 5 / — / — / 5 | affordable | unclear_need | — / — / — / 5 |
| F02 | not_needed | not_needed | — / — / — / 5 | affordable | Same | Same |
| F03 | worth_considering | worth_considering | 5 / — / 5 / 0 | affordable | Same | Same |
| F04 | worth_considering | worth_buying | 4 / 5 / — / 5 | affordable | Same | Same |
| F05 | unclear_need | unclear_need | — / 2 / 0 / 5 | affordable | Same | Same |

## Validation and remaining limits

- 152 tests passed across the calibration, adaptive and legacy behavior, financial readiness, credit estimation and projection, and guided input suites. The calibration suite includes 30 primary scenarios, nine directional checks, one risky-estimate regression, and one variable-income check.
- `npm.cmd run typecheck`, `npm.cmd run build`, and `node tests/browser-guided-decision.mjs` passed. The browser harness uses a locally served build and intercepted API responses.
- GitNexus upstream analysis reported medium risk for `resolveBehavioralDecision` and `combineAssessments`, and low risk for `reconcileEvidence`. The production call paths include the decision hook, guided results, and product details. The assessment function itself had high reach with tests included and received no production edits. The full-text extension was unavailable on this Windows host. Symbol impact and CLI change detection were available. Graphify’s local graph was refreshed.
- `git diff --check` and separate whitespace checks of the two untracked files reported no whitespace errors. `node .gitnexus/run.cjs detect-changes --scope all --repo . --limit 100` reported high aggregate risk across 13 affected flows in the tracked diff. The untracked suite was validated by Vitest and TypeScript.
- F01 covers a legacy state. The adaptive replacement route asks a single condition question and discards dependent answers on edit, so it cannot retain both conditions through normal input. The current question set captures the consequence of missing a work start date. Exact functional deadlines and upcoming essential bills have no dedicated inputs.
- The localized initial choices were checked against the eight internal motivations. Replacement and functional need pass through directly. Upgrade and interest resolve through their detail choices. The primary fixtures exercise seven motivations, and the existing adaptive routing suite also covers the unclear route directly.
- Financial profiles model monthly aggregate obligations and discretionary cash. E01 expresses already-committed funds through a low safe cash balance. E04 exercises the shared engine’s balance-inclusive reserve input. The guided profile uses separately held reserves, with available cash entered outside those reserves. F04 verifies provider fallback and confirmed terms at the engine level.
- The tests establish deterministic behavior on synthetic fixtures. Real-world recommendation accuracy still needs evidence from users.

## Future sprint priorities

| Proposal | Evidence and disposition |
| --- | --- |
| Financial Resilience Engine | No evidence for a dedicated engine. If shortfalls recur in real use, first check whether users can identify discretionary cash after upcoming essential bills. |
| Opportunity Cost Engine | No demonstrated need for a formula. In A05 the existing repair answer identifies the relevant lower-cost option. |
| Recommendation Engine V2 | The three confirmed failures were addressed within the existing engine. Collect real-world outcome evidence before considering a replacement. |
| Questionnaire refinement | Consider a narrow deadline input only if users repeatedly need to distinguish exact dates with the same reported consequence. The existing adaptive route already distinguishes real consequences from promotional expiry in these fixtures. |
| Decision history and personalization | Repeated decisions and user outcomes were outside the suite, so there is no evidence here for personalization changes. |

## Working changes

Production edits are in `shared/decision-engine/decision-resolver.ts`, `shared/decision-engine/evidence-reconciliation.ts`, and `shared/decision-engine/combined-assessment.ts`. The regression suite is `tests/decision-calibration.test.ts`. The report and suite are untracked. The working changes are uncommitted. Pre-existing changes in `AGENTS.md`, `CLAUDE.md`, and `.codex/` were preserved.
