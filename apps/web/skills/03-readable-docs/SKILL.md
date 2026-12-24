---
name: 03-readable-docs
description: "Write and repair wiki pages and team documentation for people: instructions, explanations, reference, decision records, policies, runbooks, onboarding, and the structure of a wiki space. Use when asked to document something, write or rewrite a page, make a wiki readable, merge duplicates or refresh stale pages; also «напиши документацию», «оформи страницу», «инструкция», «регламент», «ADR», «ввод новичка», «наведи порядок в вики», README. Not for articles, posts, ads, interface text, job applications or personal letters."
version: 1.0.0
tags: [writing]
---

# Pages that are found, understood and trusted

Readers complain most about missing, wrong and ambiguous content, then about pages they cannot find. Style comes after.

Evidence grades: **A** several experiments, **B** one good study, **C** practice, **D** our judgement. Sources: `references/evidence.md`. Templates: `references/templates-en.md`, `references/templates-ru.md`.

## Before writing

1. **Who opens it, with what question, what will they do next?** No answer: ask. Nobody to ask: name the likely reader and write for them.
2. **Search first.** Repair the page that exists instead of adding a second one. One fact lives in one place, others link to it. C. A task is different: it is a snapshot and may copy the fact.
3. **Choose one type.** One page, one task of the reader. But do not scatter that task over five linked pages: broken-up documentation is a known complaint. B

| Type | Question | After the opening | Keep out |
|---|---|---|---|
| Instruction | How do I do it? | what you need, steps with results, if it fails | history |
| Explanation | Why is it so? | the point, how it works, limits, example | steps |
| Reference | What is the value? | one table in one order, example | reasoning |
| Decision | What did we decide? | status, decision, reasons, rejected options, effects | minutes of the meeting |
| Policy | What must I do? | who, what, by when, exceptions, whom to ask | "where possible" |
| Runbook | What do I press now? | sign, check, action, what you should see, way back, whom to call | architecture |
| Notice | What changes for me? | what and when, whom it concerns, what to do and by when, where to ask | reasons at length |
| Onboarding | What do I do today? | day 1, week 1, first result, whom to ask | forty links |

An incident review is a report: `04-readable-reports`.

## The page

4. **Title in the words of the reader**, clear outside its section, about 65 characters at most. "Release to production", not "General information about releases". C
5. **Opening "In short"**: the answer itself in 2 to 4 lines, about 60 words, with the choice and the danger if there is one. C. On a page of under about 150 words the first paragraph is enough, no label needed.
6. **Last line of the page: owner, date checked, what makes it out of date.** The owner is a person. B for the owner (a link, not a cause), C for the date
7. **Length.** Aim at 500 words without code and tables, one to three minutes. Longer is right for a runbook or a reference, and whenever cutting would drop a condition. D
8. **A step has an action, where to look, the expected result and a way out of an error.** B. Decide on the spot: "the log says X: do not restart, write to Y". The danger stands in the step where the harm would happen, not in a section below. C
9. **A condition can be measured**: "errors above 5% for 10 minutes", not "many errors". B
10. **An example works as it stands**, whole and explained. B
11. **A picture serves one purpose**: to find a button or compare a state (B, disputed). The main point of a diagram is also said in words. B
12. **Out of date?** Say so in the first line, link to the replacement, take it out of normal search. C

## When an AI agent writes the page

- The draft is yours, the facts need proof. Link each claim to the code, page or person it comes from. No source: mark it "not checked" or leave it out.
- Try each command exactly as the page prints it, on a test copy, and write down what you saw. Never run one that deletes, restores or restarts something real just to check it. Not tried: tell the author which ones.
- No trace of your work: no "I analysed", no options you went through, no retelling of the request, no "updated version".
- Do not invent the owner or the date checked. Not known: leave that line out of the page and ask the author who the owner is. A person confirms both.
- Tell the author what is missing: a phone number, a stand-in, a case nobody described. On the page name a gap only if the reader would be stuck without knowing it.
- Say what you changed and why in the note to the change, not on the page.
- One page serves people and agents. Make a second, technical one only when full lists, commands and limits would get in the way of a person. Then link the two, and keep each fact in one of them.
- Something was discussed and not decided, and readers will ask about it? One line: "Cameras: not decided, no rule yet".

## The space

- The front page: what the team does, 5 to 7 frequent tasks, whom to ask.
- Sections follow the subjects of the team. The type of page is a label, not a folder.
- A system changes: its page changes in the same task. B, a link
- Removed something on purpose? Write what, why and what replaced it, or someone will bring it back. C
- Archive what is replaced. Do not archive a runbook because nobody opened it.

## Check

- [ ] The title and "In short" answer the question.
- [ ] Every fact has a source or a mark.
- [ ] Someone who came from search understands it without the pages around.
- [ ] Every condition, limit and exception of the source is still here.

**Script.** `scripts/readcheck.py` in the folder of the skill `01-readable-core`, which lies beside the folder of this file. Run it with python3 and `--type page` or `--type runbook`. Its warnings are hints: look and decide. No script or no Python? Skip it and ask yourself: is the answer in the first lines, can a condition be read in two ways, is anything said twice, what can go?
