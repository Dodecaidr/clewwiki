---
name: 02-readable-tasks
description: "Write tasks, tickets, bug reports, requirements, epics and assignments that the person or AI agent who gets them understands on the first read, and the short texts of a Scrum or Kanban team: sprint goal, definition of done, daily message, retrospective and sprint results. Use when asked to write or fix a task, ticket, issue, user story, bug report, spec for an agent, epic, spike or a request to a colleague; also «поставь задачу», «опиши баг», «напиши тикет», «ТЗ», «требования», «поручение», «разбей на задачи», «цель спринта», «критерии готовности», «итоги ретро». Not for a plan of your own coding steps. Not for articles, posts, ads, interface text, job applications or personal letters."
version: 1.0.0
tags: [writing]
---

# Tasks that are understood the first time

A task is good when a stranger can say, after one minute: what changes, how to check it, what is not included.

Letters after a rule say how well it is proven: **A** several experiments, **B** one good study, **C** practice, **D** our judgement. Sources: `references/evidence.md`.

## Steps

1. **Pick the type**: bug, feature, requirements, small fix, research, task for an agent, assignment, epic.
2. **Take its template** from `references/templates-en.md` or `references/templates-ru.md`. Write in the language of the team. Sprint goal, "done" for the team, daily message, retrospective, sprint results: `references/agile-en.md` or `references/agile-ru.md`.
3. **Fill it only with facts you have.** Never invent steps, versions, numbers, names or deadlines. A gap that stops the work becomes a question in the task. Other gaps you tell the author, not the reader.
4. **Write the title last.** It must be true of the finished text.
5. **Cut.** Each fact once. Keep a ban as hard as it was given: "do not change X", without an "until" or an "unless" of your own. A limit that is already a check is not repeated as a limit. Drop the lines marked "if needed" when they change nothing; in the others write "unknown" rather than drop them.
6. **Check** with the list below.

When facts are missing, ask at most three questions, the ones that change the result. If you cannot ask, write the assumption into the task.

## Rules

1. **Say how it is now and how it should be.** People forget the second half most: only 35% of bug reports state the expected behaviour. B
2. **A bug has steps and the exact error text.** Developers rate these highest. B. Could not repeat it? Say so and give the time it happened.
3. **"Done when" is 1 to 5 checks answered yes or no.** Include one failure or empty case. B, weak link
4. **One task, one result.** Two results are two tasks. B for agents, C for people. Split big work by what will work when a part is done, not by layer (database, then screen), and say which part waits for which. C
5. **Short, but complete on its own.** Copy the needed fact in, with a link to its source, instead of "as discussed". B for agents
6. **Name the thing.** Replace "it", "this", "there" where two things are in play. Unclear pronouns do more harm than the passive voice. B
7. **Replace words without a measure**: fast, convenient, if possible, etc. Give a number, an example or a list. C
8. **Say why, and what wins if goals collide.** Then the reader can decide when the plan breaks. B for passing on the intent
9. **Way unknown? Set the goal "find out", not "achieve".** Give a time limit and the decision that depends on the answer. B
10. **Next to a target number, say what must not get worse.** C
11. **A date, not "urgent".** An assignment has one owner, one result, one date. C
12. **Ask for a retelling before big work starts.** Authors are poor judges of whether they were understood. A for the mistake, B for the cure

## Title

- Bug: what breaks + where + when. "CSV export drops rows when a name has a comma".
- Work: verb + thing + result. "Show stock on the product card".
- Usually 5 to 12 words (C); for agents up to 20 did well (B). No "Problem with…", "Improve…", "Urgent".

## Size

- A wording fix is one line: where, now, needed. No story, no checks.
- More than 5 checks usually means several tasks (D).
- Leave out: implementation without a reason, project overview, history of the discussion, passwords, personal data.

## For an AI agent

The template has the lines it needs: a command that proves the work, an example, limits, what to do when unclear. Search for a duplicate first: in one study 23% of 600 rejected agent pull requests were duplicates. B

## Do not

- Force "As a… I want… so that…": one study of 8 teams found no link between how well the form is kept and delivery on time. B, disputed
- Demand Given/When/Then unless tests are run from it.
- Make optional fields required. People fill them with noise.

## Check

- [ ] Title alone tells this task from its neighbours.
- [ ] Now and needed are both there.
- [ ] Every check can be answered yes or no, and I know how. For a bug one check covers all the reported cases, not only the likely cause.
- [ ] A guess about the cause is marked as a guess.
- [ ] Doing exactly what is written cannot give the wrong result.
- [ ] Nothing important lives only in my head or in a chat.

**Script.** `scripts/readcheck.py` in the folder of the skill `01-readable-core`, which lies beside the folder of this file. Run it with python3 and `--type task`. Its warnings are hints: look and decide. No script or no Python? Skip it and ask yourself: is the answer in the first lines, can a condition be read in two ways, is anything said twice, what can go?
