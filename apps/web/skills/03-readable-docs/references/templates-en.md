# Page templates (English)

`<…>` holds a hint: replace it. Keep a line with "if needed" only if the reader would act differently without it. The others are always needed. Leave no empty sections.

The last line of every page, if the owner is known. Not known: leave the line out and ask the author.
```
Owner: <person> · Checked: <date; a person sets it, an agent leaves this part out> · Read again if: <event>
```

## Instruction
```
# <Action in the words of the reader>

**In short.** <The answer in 2–4 lines. On a short page a plain first paragraph is enough.>

- **You need:** <if needed: access, tool, data>

1. <Condition, then action.> You will see: <…>
2. <if needed: A choice is made right here: "The log says X: do not do Y, write to Z".>

**If it fails:** <if needed: what you see → what to do → whom to ask>
```

## Runbook
```
# <What broke>: what to do

<One sentence: the first action and the main danger.>
**Sign:** <alert or measurable condition>. Normal: <…>

1. Look: `<command>`.
2. **It shows <X>:** <do not … (why it is dangerous). Do …, write to whom>
3. **It does not show <X>:** `<command>`. In <time> you will see: <…>
4. No help within <time>: call <whom, phone, at night or not>

**How much time there is:** <if needed: what is lost and when>
**How to undo:** <if needed: only if a step can be undone>
```

## Explanation
```
# <The point in one sentence>

<How it works, with an example.>

**When this is not true:** <if needed: limits>
```

## Reference
```
# <What can be found here>

| Name | Value | Meaning | Default |
|---|---|---|---|

Example: <if needed: one that works>
```

## Decision
```
# <What was decided>

<Status>, <date>. <Accepted: who decided. Proposed: who decides and when.>

- **Situation:** <what forced the decision, what limits there were>
- **Decision:** <one or two sentences>
- **Why:** <reasons and their evidence>
- **Rejected:** <option: why not>
- **What it changes:** <if needed: good and bad; we look at it again if …>
```

## Policy
```
# <What the reader must do>

In force from <date>. Based on: <order, contract or "team decision">.

<The rule for everybody: one or two sentences or a list.>

| Case | What to do | By when |
|---|---|---|

- **What changed:** <if needed: one sentence, if people still remember the old rule>
- **Exceptions:** <if needed: …>
- **Not decided yet:** <if needed: what the reader will ask about anyway>
- **Not sure?** Ask: <if needed: person or channel>
```

## Notice of a change or planned work
```
# <What changes> <when: date, time, time zone>

- **Whom it concerns:** <…>
- **What you do:** <action and date, or "nothing">
- **What will not work:** <if needed: what and for how long>
- **Questions:** <if needed: where to write>
```

## First days of a new colleague
```
# First days: <team>

**Day 1:** <if needed: actions, each with a person who helps>
**Week 1:** <if needed: …>
**First result:** <a small finished piece of work>

| Question | Whom to ask |
|---|---|
```

## Before and after

The examples are invented. The author found out the new numbers, names and dates before writing. If you could not, write "unknown".

| Before | After |
|---|---|
| General information about releases | Release to production |
| This document describes the procedure for obtaining access | The team lead gives access to the database within one working day. Write to them: your role and for how long |
| Restart the service under heavy load | If the queue is longer than 1,000 jobs for more than 5 minutes, restart `worker`. In 2 minutes the queue should shrink. It does not: call the owner of the service |
| I analysed the code, the timeout is probably 30 s | You opened the file: "The timeout is 30 seconds (`config.ts`)". You did not: "The timeout is 30 seconds, not checked" |
