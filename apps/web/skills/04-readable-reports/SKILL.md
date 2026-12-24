---
name: 04-readable-reports
description: "Write analytical notes, research and A/B test reports, status updates, incident reviews, comparisons with a recommendation, letters asking for a decision and meeting notes, so that a busy reader gets the conclusion and can decide. Use for any report, memo, brief, summary for management or decision request; also «аналитическая записка», «отчёт», «статус проекта», «разбор инцидента», «сравни варианты», «письмо руководителю», «итоги встречи». Not for articles, posts, ads, interface text, job applications or personal letters."
version: 1.0.0
tags: [writing]
---

# Reports that lead to a decision

The reader should learn from the first paragraph what happened, what you propose and what they must do.

Evidence grades: **A** several experiments, **B** one good study, **C** practice, **D** our judgement. Sources: `references/evidence.md`. Seven templates: `references/templates-en.md`, `references/templates-ru.md`.

## Pick by question

| Reader asks | Template | Length (D) |
|---|---|---|
| What is going on and what do we do? | Note | 1 page |
| What did the study or test show? | Study report | 1 page + details |
| Are we on time? | Status | half a page |
| What broke and what will change? | Incident review | 1–2 pages |
| Which option? | Comparison | 1 page |
| What do you want from me? | Decision letter | up to 100 words |
| What did we agree? | Meeting notes | decisions and actions |

**Two fit?** Take the one whose question the reader asks. "What do we do after the test?" is a note with one table from the test, not three templates in one.

## Rules

1. **Conclusion and request in the first paragraph.** It must make sense without the rest. B
2. **The title is the conclusion.** "Half of the requests are about signing in", not "Analysis of requests". One line, and no surer than the data: if something else may explain the change, write "in October", not "because of". C
3. **Main results in one table near the top.** B
4. **Arguments follow the reader's problem, not the order of your work.** Method goes last or into an appendix. C
5. **Probability as a number**: "likely (55–80%)". A word alone is read in very different ways. A. The number comes from the source or from the person who made the estimate. Nobody gave one: write "chance not estimated" and why.
6. **Two different sentences**: how likely the event is, and how good the data are. B
7. **Name the range and the reason for doubt.** Do not write "I am not sure" or "everything may be different". B for the range, C for the reason
8. **A change both ways**: "from 2% to 3% of orders, one and a half times". A for the pull of relative numbers, C for giving both. The chance of an illness after a test, and the like, as counts: "9 of 100". A
9. **Fact, assumption, judgement kept apart.** Name the assumption the conclusion stands on and what follows if it is wrong. C
10. **Give the strongest argument against you**, and the sign that would change your mind. Take the threshold from the data and check what it measures: a level or an increase. No threshold: leave the sign out. C
11. **One recommendation, not "A or perhaps B". It has who, what, by when, and its price in one sentence**: "24,000 a month dearer, but the launch gets a date". A for direction, small effect
12. **Bad news in the first two sentences, with the reason and a way out.** No cushion, no cheerful ending. D: studies disagree
13. **A status colour comes with a measurable sign**: "14 of 20 done, plan 17". About 60% of reports in one study were bent, over twice as often to the good side. B
14. **A letter: one request, one date, no extras.** B for short, C for the date
15. **Test the request against the data.** If the numbers do not support what you were asked to write, say so in the text and tell the author first. Work out what would have to be true: "it pays off from 1,500 more orders a year". Name what you held constant. Measure the option you recommend with the same yardstick. C
16. **No proven difference is a result.** Write "the test did not show a difference", never "there is no difference", and never keep testing until one appears. C
17. **Say whose estimate it is**: measured, told by support, counted by us. C

## Numbers you may use

Only those from the source. You may calculate from the source, and then show how. A range you worked out yourself needs the method beside it. No made-up percentages, ranges or confidence. The scale of words is in the templates file. It is a convention and does not turn a word in the source into a number.

## Not for

- Teaching or a story: there the order "from the start" often works better.
- Heavy personal news: talk, do not send a memo.
- A formal report under a standard such as ГОСТ 7.32: keep its order, put a half-page summary on top if allowed.

## Length

A manager's note is one screen, about 250 to 350 words without tables. The first lines hold the answer, the date and the request, with the main number. After that each fact stands once: in the table or in the text, not in both. Only the main number is repeated. Steps nobody has taken on are one line, not a table of "not set".

## Check

- [ ] Read only the first paragraph: conclusion, reason, request.
- [ ] Read only the headings: they make an argument.
- [ ] Every number has a unit, a period and a source.
- [ ] Limits and what the data do not show are named.
- [ ] Actions have an owner and a date, or say "no owner yet".

**Script.** `scripts/readcheck.py` in the folder of the skill `01-readable-core`, which lies beside the folder of this file. Run it with python3 and `--type note` (a status, a review or a comparison too) or `--type letter`. Its warnings are hints: look and decide. No script or no Python? Skip it and ask yourself: is the answer in the first lines, can a condition be read in two ways, is anything said twice, what can go?
