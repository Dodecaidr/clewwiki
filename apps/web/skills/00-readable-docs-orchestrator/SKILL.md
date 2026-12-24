---
name: 00-readable-docs-orchestrator
description: "Router for working documents that people read: tasks and tickets, sprint goals, retrospectives, wiki pages and documentation, analytical notes, reports, status updates, incident reviews, decision letters, meeting notes, presentations, charts and tables. Use when asked to write, rewrite, shorten or review such a document, or when a text is hard to read; also «напиши документацию», «поставь задачу», «сделай отчёт», «подготовь презентацию», «сделай читаемо», «слишком длинно», «ничего не понятно». Not for articles, posts, ads, interface text, job applications or personal letters."
version: 1.0.0
tags: [writing]
---

# Working documents people can read

One aim: the reader finds the answer fast, understands it the first time and knows what to do.

## Route

Read `01-readable-core` always, then one more skill. They lie in folders beside this one. If you read them in a wiki, open each by its name. The first one holds a script, so a person has to add it to a wiki.

| The reader needs to… | Skill |
|---|---|
| do a piece of work: task, bug, requirements, epic, assignment; also the texts of a team at work: sprint goal, definition of done, daily message, retrospective, sprint results | `02-readable-tasks` |
| find out or repeat something later: wiki page, instruction, reference, policy, decision record, runbook, notice of a change | `03-readable-docs` |
| understand and decide now: note, report, status, incident review, comparison, letter, meeting notes | `04-readable-reports` |
| see it: slides, chart, table, diagram | `05-readable-slides` |

- Two needs, two documents that link to each other. A decision goes into a report, the way things work goes into the wiki.
- An incident review is a report. The steps to repair it next time are a runbook page.
- An article, a post, an advert or a button label is not for these skills.

## Order of work

1. **Reader.** Who opens it, with what question, what will they do next? No answer and nobody to ask: name the likely reader in your reply and write for them.
2. **Facts.** Collect them and note where each comes from. Never fill a gap with a guess, and do not make a limit softer or a promise firmer than the source.
3. **Template** of the type, from the skill. It is a menu, not a form. Keep a line marked "if needed" only if the reader would act differently without it.
4. **Draft**: the answer first, then what supports it. Each fact once; only the main number may stand both in the first lines and in its table.
5. **Cut.** This step decides whether the text is better than one written without a template. Go line by line and delete:
   - a fact already said above, in a table, a list or a heading;
   - rows and columns full of "not set", "none", "unknown". A line that is always needed may say "unknown": that tells the reader something;
   - limits and notes that change nothing for this reader;
   - your own additions that nobody asked for.
6. **Check** with `01-readable-core`: the script for hints, then the five questions.
7. **Fresh reader.** For a document that many people will use, give the text alone to someone, or to a separate agent, who does not know the subject. Ask three to five questions about it. A wrong answer means the text needs work.

Hand over the document itself. Tell the author beside it, not inside it, what is unknown, what you assumed and what you recommend on your own. An unknown goes into the document only when the reader must act on it, in one line. Do not describe how you wrote it.

## When rules collide

Correct and complete, then easy to find, then clear, then short, then good-looking. Never drop a condition, a limit or an exception to save words.

A house template, a contract or a standard wins over these skills. Put a short summary above it if you may.
