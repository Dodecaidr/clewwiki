---
name: 05-readable-slides
description: "Plan and write slides, charts, tables and diagrams that are understood at a glance: decision deck, results review, training, feature demo, reading deck, chart title, table layout. Use when asked for a presentation, slides, a deck, a pitch to management, a chart, a table or a diagram in a document; also «презентация», «слайды», «график», «таблица», «схема», «защита проекта», «демо». Covers content and order. Not for visual style, plotting code or spreadsheets, articles or posts."
version: 1.0.0
tags: [writing]
---

# Slides, charts and tables that speak

One slide, one conclusion. The headline says it, the body proves it.

Evidence grades: **A** several experiments, **B** one good study, **C** practice, **D** our judgement. Sources: `references/evidence.md`. Outlines and examples: `references/templates-en.md`, `references/templates-ru.md`.

## First decide

1. **Show or read?** A deck for a talk has few words. A deck to be read has full sentences and sources. One file cannot do both well. C
2. **Do you need slides at all?** For adults slides alone do not add understanding; school pupils did gain. For a decision with many details a one-page note is often better: `04-readable-reports`. A for lectures, D for decisions
3. **What should they do afterwards?** This is the first slide and the last one. D
4. **Do the numbers support the request?** Work out when it pays off and put that number on a slide. If they do not, tell the author before you make the deck. Measure the option you recommend with the same yardstick. C

## Slides

5. **The headline is a full sentence with the conclusion**, two lines at most. "Half of the requests are about resetting a password", not "Analysis of requests". B
6. **Under it one proof**: a chart, a table, a picture, an example. B
7. **Remove what is interesting but not needed**: jokes, stock pictures, side facts. A
8. **Point at the main thing** with colour, an arrow or a label, the rest in grey. Tidying alone is not enough. A
9. **Hard things come in parts**, one per step. A
10. **Do not read slides aloud.** Key words on the slide, the talk opens them up. A. Sums, sources and small print go to the notes or the appendix. Reading aloud can help beginners when there are no pictures.
11. **End with the conclusion and the request**, not with "Thank you. Questions?" or a list of topics. B

Read the headlines alone, one after another. They must tell the whole story.

## Charts

12. **The title is the conclusion and matches the data exactly.** People remember the title, even when the chart says otherwise. B. Under it: what is measured, unit, period, source.
13. **Compare on one common scale**: bars, points, lines. Areas and circles only for a rough picture. A
14. **Bars start at zero.** A cut axis misleads about 8 people in 10, a warning does not cure it. A
15. **Labels on the lines, not in a legend.** A
16. **Never colour alone.** Add a label or a shape. C

## Tables

17. **Exact values in a table, trend and shape in a chart.** B, studies disagree
18. **Put what is compared in columns, sort by size, round** to what the decision needs. C
19. **Numbers to the right, same number of decimals, unit in the heading.** C. No data: a dash and a word why.

## Diagrams

20. **Draw one when links or places matter**: who passes what to whom. Label the arrows. Say the main point in words beside it. B

Attention that lasts 10 minutes, "words are 7% of meaning", 10/20/30 and 7×7 are not findings. Do not quote them.

## Check

- [ ] The headlines alone tell the story.
- [ ] Each headline follows from what is under it.
- [ ] Show a chart for 5 seconds and ask what it says. The answer is its title.
- [ ] Every number has a unit, a period and a source. Nothing is invented to fill a chart.

**Script.** `scripts/readcheck.py` in the folder of the skill `01-readable-core`, which lies beside the folder of this file. Run it with python3 and `--type slides`, or `--type deck` for a deck to be read. It takes Markdown with one `#` or `##` heading for each slide. Its warnings are hints: look and decide. No script or no Python? Skip it and ask yourself: is the answer in the first lines, can a condition be read in two ways, is anything said twice, what can go?
