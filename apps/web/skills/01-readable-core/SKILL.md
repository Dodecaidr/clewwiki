---
name: 01-readable-core
description: "Core rules and a checker for clear working text in Russian and English: what comes first, headings, sentences, words, lists, how to cut, how to test on a reader. Use together with the readable-tasks, readable-docs, readable-reports and readable-slides skills, or alone to edit a text that is hard to read; also «сделай понятнее», «сократи», «упрости текст», «проверь читаемость». Not for articles, posts, ads, interface text, job applications or personal letters."
version: 1.0.0
tags: [writing]
---

# Clear working text

Evidence grades: **A** several experiments or a meta-analysis, **B** one good study, **C** practice, **D** our judgement. Most studies are on students and teaching texts, not on wikis. Sources: `references/evidence.md`.

Work from top to bottom: we put order before wording and wording before looks (D).

## 1. Order

1. **Answer first**: in the title, in the first paragraph, in the first sentence of a paragraph. Readers in a hurry spend more time there. B. Teaching texts and stories are different: there the natural order often works better.
2. **The first lines hold everything that must not be missed.** What is in a summary is understood better, what is left out of it is understood worse. B
3. **One paragraph, one thought.** The thought first, then the reason, then the exception. C
4. **Step: condition, action, what you will see.** "If the queue is longer than 1,000, restart `worker`. In 2 minutes it should shrink." A choice is made on the spot, inside the step, not by a jump to another section. C
5. **Two layers.** The short way on top, details below or behind a link. Detailed help makes beginners learn more and experts learn less. A

## 2. Headings, lists, emphasis

6. **A heading says what the section says**, key word first. "Restore the database from a copy", not "General information". A
7. **Head all topics of a level or none.** Topics without a heading get lost next to those with one. B
8. **Steps and items of one kind go into a list. Reasoning stays prose.** A list can hurt memory for the text around it. B
9. **Mark only what causes a mistake if missed.** At most one or two places on a screen. A for the effect, D for the number
10. **Keep a caption next to the thing** it explains. A

## 3. Sentences

11. **Do not split what belongs together.** Keep subject and verb side by side, take the insertion out into its own sentence. This matters more than length. A. For Russian B, measured by reading time only
12. **Divide a sentence that holds two thoughts, not one that is merely long.** Chopping by word count hardly helps. A
13. **Keep "because", "so", "but" when you divide.** Without them the reader has to guess the link. B
14. **Name who acts** when it matters who does it. The passive is fine when it does not. B
15. **Repeat the noun** when "it" or "this" could mean two things. One thing has one name in the whole text. B
16. **Say what to do**, not what not to avoid. "Do not press X" is right where people press X by habit, and for limits and safety. C
17. **Do not make the reader hold things in mind**: no "see above", "except in cases from item 3". Working memory holds about four things. A for the limit

## 4. Words and numbers

18. **The common word, not the rare one.** B
19. **Drop a term you can do without. Explain at first use the one you need**, in plain words around it. B
20. **A verb, not a noun made of it**: "check the rights", not "perform a check of the rights". C
21. **Measure instead of "fast", "many", "if needed".** C
22. **A number comes with its unit, date and source.** A change is given both ways: "from 2% to 3%, one and a half times", because a relative number alone looks bigger. A for that effect, C for the rest
23. **Mark what is fact, what is a guess, what is unknown.** C

## 5. Cut

Say each fact once. Then delete and see if anything is lost:
- the introduction about the document itself, the history, the story of how you worked;
- repeated thoughts, praise, amusing details (they make people learn less, A);
- a sentence that is true of any project;
- empty fields, "not set" rows, a summary that repeats the lines right under it.

Do not cut: conditions, limits, exceptions, units, who and when, how to recover from an error. Half the length saves time but does not by itself help understanding. B. Simpler wording did help readers with little education. B

## 6. Check

**Script.** `python3 scripts/readcheck.py <file>`, the path counted from the folder of this file (add `--type task|page|runbook|note|letter|slides|deck`). It gives hints with line numbers. Look at each and keep the text when it is right. No Python: go on to the questions. Thresholds are ours, not from science. Do not rewrite only to silence it.

**Five questions:**
1. From the headings and first sentences alone, is it clear what this is about and what to do?
2. Is something important missing from the first lines?
3. Can any condition be read in two ways?
4. Is each reason stated, or must the reader guess?
5. What can go with no loss?

**Reader.** You cannot judge your own text: people who know the answer misjudge what others know, and being warned does not help. A. Never ask "is it clear?". Ask "what would you do first?", "what happens if…?", "where is the limit?".

A readability score is not a pass mark: it cannot see order, insertions or what the reader knows. "At most 7 items" is about recall, not about lists on a page.

Russian texts: also read `references/russian.md`.
