# Evidence for the task rules

Read on 2026-12-24. [full] the needed parts of the full text, [abstract], [second-hand].

| Rule | What was found | Source |
|---|---|---|
| 1 | 2,912 bug reports of nine projects: what happened 93.5%, steps 51.4%, expected behaviour 35.2%, all three 22.1% | Chaparro 2017 [full] vince-nlp.github.io/papers/fse17.pdf |
| 2 | Survey of 466: steps first, then stack traces and tests. Easier to read reports were closed sooner | Zimmermann 2010 [full] thomas-zimmermann.com/publications/files/zimmermann-tse-2010.pdf |
| 3 | 1,345 stories, 8 teams: form quality not linked to delivery time; number of acceptance criteria weakly linked, significant in 3 teams of 8 | Molenaar, Dalpiaz 2025 [full] webspace.science.uu.nl/~dalpi001/papers/mole-dalp-25-re.pdf |
| 4, 5 | 3,180 Copilot pull requests: accepted 77% when the task scored high on all useful traits, 46% when low. All traits: 118 issues against 292. Self-contained +16.7%, clear scope +16.4%. A link, not a cause; scored by a model | [full] arxiv.org/abs/2512.21426 |
| 6 | 25 people: unclear pronouns, 1.23 missed entities against 0.23. Passive voice: small harm | Frattini [full] arxiv.org/abs/2401.01154 |
| 7 | List of requirement smells; about 4 warnings of 10 are false | Femmer 2017 [abstract] arxiv.org/abs/1611.08847 |
| 8 | Orders in 4 battalions: the subordinate's decision matched the intent in 17 of 32 cases, 11 without lucky matches | Shattuck, Woods [second-hand] |
| 9, 10 | When the way is unknown a goal to learn beat a goal to perform. Hard targets can invite cheating: an argument, the cure was not tested | Seijts, Latham 2005 [full]; Ordóñez 2009 [abstract] |
| 12 | 40 pairs: when speakers thought they were understood, they were wrong 46% of the time. Repeated in 2022 | Keysar, Henly 2002; Lau 2022 [second-hand] |
| 12 | Handover scheme with a retelling, 9 hospitals: 23% fewer errors. The retelling was one part of several | Starmer 2014 [second-hand] |
| agent | 600 rejected agent pull requests: 23% duplicates | [full] arxiv.org/abs/2601.15195 |

## Team texts (`agile-en.md`, `agile-ru.md`)
| About | Finding | Source |
|---|---|---|
| ready to start | One bank, two surveys (298 and 337 answers): requirements refinement rated first and task dependencies second of 25 causes of late delivery. An opinion of those asked | Kula 2025, chapter 2 [full] doi.org/10.4233/uuid:bac03d30-f65e-49f9-9feb-aae8f67122b6 |
| done | 137 practitioners: 93% find the list valuable; items understood differently or hard to verify in 70% of projects or more | Kopczyńska 2022 [full] arxiv.org/abs/2208.04003 |
| daily message | 15 teams, 102 meetings: people valued solving problems most and the retelling of yesterday least | Stray 2018 [full] arxiv.org/abs/1808.07650 |
| retrospective | 37 meetings in one company: some topics came back for years; statements about estimates matched the data only in part, statements about open bugs did match | Lehtinen 2017 [full] doi.org/10.1007/s10664-016-9464-2 |
| sprint goal | Rule of the Scrum Guide; no experiment on how to word it was found | scrumguides.org/scrum-guide.html |
| story form | 1,345 stories, 8 teams, one organisation: no link between the form and delivery on time | Molenaar, Dalpiaz 2025 [full] webspace.science.uu.nl/~dalpi001/papers/mole-dalp-25-re.pdf |

## Not proven or disputed
- Quality of user stories: six open projects (Scott 2021, ezequielscott.github.io/files/SWQD2021.pdf) report a link with bugs, rework and delays, but the abstract and the conclusion give opposite directions for bugs.
- Issue templates: fewer comments in two large studies, but closing got faster in one and slower in the other.
- INVEST, definition of ready, job stories, Given/When/Then: no measurements of benefit found.
- In tasks for Copilot detailed steps to reproduce went with fewer accepted pull requests (−11.5%), work split into concrete steps with more (+7.6%). Links, not causes. We keep the steps to reproduce: people need them.
- No experiment compares whole templates. Ours are put together from separate findings.
