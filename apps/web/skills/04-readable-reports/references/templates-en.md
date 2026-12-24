# Report templates (English)

`<…>` holds a hint: replace it. Drop the lines with "if needed" when they would not change the reader's decision. The others are always needed: no data, say so. Write each fact once.

## Note
```
# <Conclusion: what is going on and what to do>

<Needed from you: the decision and the date. We propose: … The main reason with a number.>

**Why:** <2–3 arguments, each with a number and a source; numbers to compare go into a table>
**Best argument against:** <…>. We still propose it because <…>.
**How sure:** <if needed: probability as a number, if somebody estimated it; what the data do not show>
**We change our mind if:** <if needed: sign and threshold>
**Since last time:** <if needed: what changed>
<if needed: Author, date, period of the data>
```

## Study or A/B test
```
# <Answer to the question>

<Roll out / do not / run a new test>, because <…>. <Decide by …>

| Measure | Control | Variant | Difference, points and % | 95% interval |
|---|---:|---:|---:|---:|

**Written before the start:** <hypothesis, main measure, smallest effect that matters, sample size>
**What the data do not show:** <…>
**How it was checked:** <if needed: who, how many, when>
**Departures:** <if needed: failures and what they may have changed>
**Next:** <if needed: who, what, by when>
```
Take the interval from the data, or calculate it and name the method, or drop the column. No proven difference: write "the test did not show a difference, the data allow from … to …", not "there is no difference".

## Status
```
# <Project>, <date>: <on time / at risk / late>

<Finish: date. It depends on a decision: what each choice gives, a table if needed.>
<Sign: 14 of 20 done, plan 17.>
<Not on time: was <date>, now <date>. Reason: … What we do: who, what, when.>
**Needed from you:** <one action, date> / nothing
**Changed since last time:** <if needed: …>
**Risk:** <if needed: what, effect, who removes it, by when>
```

## Incident review
```
# <Service>, <date>: <what was broken>, <how long>

<Harm: who and how much. Now: restored or not.>

**Why:** <conditions that came together>. Trigger: <…>
**How we noticed and restored:** <if needed: …>
**What helped, what got in the way, where we were lucky:** <if needed: …>

| Action | Which failure it prevents | Who | By when |
|---|---|---|---|

**Timeline (<time zone>):** <if needed: time, fact>
```
Use roles in the story and names in the actions. "A person made a mistake" is not a cause.

Name a cause only when it was reproduced or the evidence shows it. "It recovered after the rollback" is not proof. Otherwise write "cause not confirmed", the versions still open and what will settle them.

## Comparison
```
# We propose <B>: <main reason>

Price of the choice: <what we give up>. Decides <who> by <date>, otherwise <what happens>.

| Criterion | A | B | Do nothing |
|---|---|---|---|

**Why not A:** <…>
**It pays off if:** <if needed: at what number>
**We change our mind if:** <if needed: …>. Can be undone: <yes / no, cost>
```
Choose the criteria before comparing: 3–5, mark the required ones.

## Decision letter
```
Subject: Decision by <date>: <what>
<Name>, please choose A or B by <date>.
I recommend A: <reason with a number>. Drawback: <…>.
Without an answer: <if needed: safe action>.
Reply with one letter. Details: <if needed: link>
```

## Meeting notes
```
# <Topic>, <date>

**Decided:** <decision>, because <…>; decided by <who>

| To do | Who | By when |
|---|---|---|

**Not decided:** <if needed: question>, prepared by <who> by <date>
**Objections:** <if needed: whose and what the point is>
```

## Words of probability

Numbers from the US standard ICD 203. People read a word alone in different ways, so print the number beside it. Nobody estimated it: write "chance not estimated".

| Word | Number |
|---|---|
| almost no chance | 1–5% |
| very unlikely | 5–20% |
| unlikely | 20–45% |
| roughly even | 45–55% |
| likely | 55–80% |
| very likely | 80–95% |
| almost certain | 95–99% |

## Before and after

The examples are invented. The author found out the new numbers, names and dates before writing. If you could not, write "unknown".

| Before | After |
|---|---|
| An analysis of requests for the quarter was carried out taking various factors into account | Half of the requests (412 of 824) are about signing in. We propose to find out first where people get stuck |
| Delivery may be delayed | Delivery will likely be late (60–70%, estimate of the delivery team): the carrier has not confirmed the flight. We expect an answer on 14 May |
| Errors are up by 50%! | The share of failed orders rose from 2% to 3%, one and a half times |
| The project is broadly on track, with some difficulties | The date is at risk: 14 modules of 20 are done, the plan was 17. Forecast 12 March instead of 5 March |
| I would like to discuss the supplier | Please choose the supplier by Thursday. I recommend B: 8% dearer, but delivers in 2 days instead of 6 |
