# Task templates (English)

`<…>` holds a hint: replace it. Drop the lines with "if needed" when the work would be done the same without them. The others are always needed: if you do not know the answer, write "unknown".

## Bug
```
# <What breaks> <where> <when>
- **Now:** <exact text or what is seen>
- **Should be:** <…>
- **How to repeat:** <steps; or "not repeated, happened on 12 March at 14:20 on the payment page">
- **Done when:** <a check that covers all the known cases>
- **Possible cause, not checked:** <if needed: …>
- **Where:** <if needed: version, browser or device>
- **Date and who is stopped:** <if needed: by when and why; workaround>
- **Do not change:** <if needed: …>
- **Known from:** <if needed: support request, date>
```

## Feature
```
# <Verb> <thing> <result>
- **For whom and why:** <who, in what situation, what is in the way now>
- **What changes:** <what the person will be able to do>

**Done when:**
- [ ] <…>
- [ ] <failure or empty case>

- **Not included:** <if needed: …>
- **Open question:** <if needed: who decides, by when>
```

## Requirements
For work with several cases and other systems. One feature needs only the template above.
```
# <What will exist and for whom>
<The problem it solves, 1–2 sentences.>

| No. | When | What the system does | How to check |
|---|---|---|---|
| 1 | <condition> | <behaviour> | <…> |

- **Not included:** <…>
- **Terms:** <if needed: word: meaning>
- **Data and other systems:** <if needed: what we take, from where, what happens on an error>
- **Limits:** <if needed: speed, access rights, storage time: in numbers>
- **Open questions:** <if needed: question, who decides, by when>
```

## Small fix
```
<Page, line>. Now: "…". Needed: "…".
```

## Research
```
# <The question, one, with a question mark>
- **What we decide by the answer:** <…>
- **Limit:** <2 days>, then write down what is known
- **Result:** <half a page with the answer, a measurement or a sample>
- **Already checked:** <if needed: …>
```

## Task for an agent
```
# <Verb> <thing> <result>
- **Goal:** <what changes and why>
- **Done when:** <a result that can be checked>
- **Check:** <command> passes; show its output
- **Where:** <if needed: files; an example to follow>
- **Do not touch:** <if needed: …; new dependencies or not>
- **Look at, but do not change:** <if needed: a guess nobody has checked>
- **If unclear:** <if needed: ask / take the simple way and write down the assumption>
```

## Assignment to a person
```
<Name>, I need <result> by <date, time>.
Why: <for what and for whom>
Done when: <form, amount, where to put it>
You have: <if needed: links, contact, budget>
If <obstacle>, then <what to do, whom to ask>.
Please write how you understood the task and whether the time is enough.
```
For a contractor add: what is not included, who accepts the work and in how many days.

## Epic
```
# <What changes for people>
- **Owner and date:** <who>, <date>
- **We will know it worked when:** <measure> goes from <now> to <target> by <date>; must not get worse: <…>
- **Parts:** <tasks, each useful or checkable alone; which one waits for which>
- **Not included:** <…>
- **Why now:** <if needed: a fact or a number>
- **Risks and questions:** <if needed: who decides, by when>
```

## Before and after

The examples are invented. The author found out the new numbers, names and dates before writing. If you could not, write "unknown".

| Before | After |
|---|---|
| Search does not work | Search misses items with a hyphen in the code. How to repeat: type "AB-12", press Enter. Now: "Nothing found". Should be: card AB-12 |
| Make the catalogue load fast | A catalogue of 500 items opens in 2 s or less on the test phone. Now 6 s. Photo quality stays the same |
| If the letter did not reach the client, repeat it | If the letter was not delivered, send it again once an hour, three times at most |
| Look into map options | Which map shows 10,000 points on a phone without delay? We choose the supplier by the answer. Limit 2 days, result: a table of measurements for three options |
| Agent, fix login | After the session expires, signing in gives error 500. See `src/auth/`. First a failing test, then the fix. Done when `npm test auth` passes. Do not change the database schema |
| Olga, sort out the hall, urgent | Olga, please book a hall for 30 people on 14 March, 10:00–13:00, up to €400. Send me the confirmation by Wednesday, 12:00. If it costs more, ask me first |
