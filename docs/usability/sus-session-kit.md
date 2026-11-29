# Usability sessions: kit (issue #96)

Technical plan §9, usability row: **5 participants, 5 tasks, then the System Usability Scale
(SUS)**. Targets: **SUS of at least 68** (the published average) and **at least 80 % task
success** (20 of the 25 attempts).

One session takes about 20 minutes. Run all five on the same build, after the #96 design fixes
are merged, and note the app version and date in the results.

## Before the sessions

**Participants.** Five people who haven't used KinLAN, ideally a mix close to PRODUCT.md's
users: one or two "caretakers" (the person others ask about the Wi-Fi), the rest everyday
members. Classmates, dorm-mates or housemates are fine. Record each as P1 to P5 only: no names or
e-mail addresses in the results.

**Set up once:**

| Item | Setup |
|---|---|
| Phone | The Infinix with the current build, signed in as a **test owner account** made for the sessions (not your own), font size at the participant's preference |
| Circle | A test Circle, e.g. "Usability test", with no members besides the test owner |
| Site for task 1 | A site created in that Circle but **not paired** ("Not paired" on the Overview) |
| Agent PC | The laptop with KinLAN Agent installed, on the network the participant will pair, with an administrator PowerShell open |
| Site for tasks 2 to 5 | Home, already paired and online, with at least one device marked "New" |
| Invitee | A second phone or a browser on the web app, signed in as a second test account, for task 4 |
| Timer | A phone stopwatch |
| Sheets | One observer sheet and one SUS questionnaire per participant (below) |

Between participants: un-pair the task-1 site (or make a fresh one), trust nothing new, remove
the invited member, and sign the app back into the test owner account.

## Script

Read this out, word for word, so every session starts the same:

> "Thanks for helping. I'm testing the app, not you: if something is hard, that's the app's
> fault and exactly what I need to find out. I'll give you five short tasks. Please think aloud:
> say what you're looking for and what you expect to happen. I can't help during a task, but you
> can say 'I give up' at any time, and that's useful too. Nothing you do here can break anything.
> Afterwards there's a ten-question form. I'll note times and what happens, but not your name.
> Is that okay?"

Wait for a yes. Then hand over the phone on the Overview of the task-1 site.

## The five tasks

Read each task card aloud, then start the timer. A task **succeeds** when the end state below
is reached without help, within the time limit. A hint, a give-up, or running out of time is a
**failure**; give the hint anyway so the next task can start.

| # | Task card (read aloud) | Success when | Time limit | Hint if stuck |
|---|---|---|---|---|
| 1 | "This site isn't connected yet. Connect it to the PC on this desk." | The agent pairs and the Overview's lights come on | 5 min | "Look for a code on the phone." |
| 2 | "Switch to the Home site. A device joined that nobody recognises. Find it and say it's shared." | The device's sheet shows "Shared" selected | 3 min | "Look for something marked New." |
| 3 | "Someone says the internet is slow. Check where the problem is." | A diagnose finishes and the participant says what it found | 3 min | "There's a button for this on the first screen." |
| 4 | "Invite a friend to see this network." | The second account joins the Circle (or the participant has the invite code ready to share) | 3 min | "Try Settings." |
| 5 | "Make a report of this network that you could send to your internet provider." | The PDF opens | 3 min | "It's near the bottom of the first screen." |

## Observer sheet (one per participant)

```
Participant: P_    Date: ________    App build: ________    Caretaker / member: ________

Task | Success (Y/N) | Time (m:ss) | Hint given | Errors / detours | Quotes
1    |               |             |            |                  |
2    |               |             |            |                  |
3    |               |             |            |                  |
4    |               |             |            |                  |
5    |               |             |            |                  |

Biggest problem seen: ______________________________________________
```

Note **detours**: wrong taps, backing out, re-reading a screen for a long time. They point to
the fixes even when the task succeeds.

## SUS questionnaire (one per participant)

Hand it over after task 5. For each statement, circle one number:
**1 = strongly disagree … 5 = strongly agree.** Answer every one; if unsure, circle 3.

| # | Statement | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| 1 | I think that I would like to use this app frequently. | ○ | ○ | ○ | ○ | ○ |
| 2 | I found the app unnecessarily complex. | ○ | ○ | ○ | ○ | ○ |
| 3 | I thought the app was easy to use. | ○ | ○ | ○ | ○ | ○ |
| 4 | I think that I would need the support of a technical person to be able to use this app. | ○ | ○ | ○ | ○ | ○ |
| 5 | I found the various functions in this app were well integrated. | ○ | ○ | ○ | ○ | ○ |
| 6 | I thought there was too much inconsistency in this app. | ○ | ○ | ○ | ○ | ○ |
| 7 | I would imagine that most people would learn to use this app very quickly. | ○ | ○ | ○ | ○ | ○ |
| 8 | I found the app very cumbersome to use. | ○ | ○ | ○ | ○ | ○ |
| 9 | I felt very confident using the app. | ○ | ○ | ○ | ○ | ○ |
| 10 | I needed to learn a lot of things before I could get going with this app. | ○ | ○ | ○ | ○ | ○ |

The statements are the standard SUS (Brooke, 1996), with "system" read as "app". Keep them in
this order: alternating positive and negative statements is part of the method.

## Scoring

For each participant:

- odd statements (1, 3, 5, 7, 9): score − 1;
- even statements (2, 4, 6, 8, 10): 5 − score;
- add the ten results and multiply by 2.5, for a score from 0 to 100.

The study's SUS is the **mean of the five participants' scores**. 68 is the published average;
above it is above average. Task success is successes ÷ 25.

`score_sus.py` (next to this file) does the arithmetic from a CSV of the circled numbers:

```
participant,q1,q2,q3,q4,q5,q6,q7,q8,q9,q10
P1,4,2,4,1,4,2,5,1,4,2
```

```
python docs/usability/score_sus.py responses.csv
```

## Results (fill in after the sessions)

Record them in `docs/test-results/` with the date, then in Chapter 4:

| | P1 | P2 | P3 | P4 | P5 | Total |
|---|---|---|---|---|---|---|
| Task 1, pair a site | | | | | | /5 |
| Task 2, unknown device | | | | | | /5 |
| Task 3, diagnose | | | | | | /5 |
| Task 4, invite | | | | | | /5 |
| Task 5, report | | | | | | /5 |
| **SUS score** | | | | | | **mean** |

Also note the three problems seen most often, and which tasks they slowed down.
