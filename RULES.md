# RETRO FLAG — Rules and Interpretations

The rules are based on official 5v5 non-contact flag football (the NFL FLAG / USA Football
format). Every number is configurable in `src/game/config/rules.ts`. Feel and physics values are in
`src/game/config/tuning.ts`.

## Implemented as in the official format

| Rule | Value |
| --- | --- |
| Field | 30 yd wide x 70 yd long: a 50 yd playing field plus two 10 yd end zones |
| Players | 5 v 5, all offensive players except the QB are eligible receivers |
| Start of possession | Offense's own 5-yard line. There are no kickoffs or punts |
| Downs | 3 downs to cross midfield. Once across, 3 downs to score a touchdown |
| Turnover on downs | Failing either series gives the ball to the opponent |
| Pass clock | The QB must throw within 7 seconds or the play is dead (loss of down) |
| Rush | Rushers line up 7 yards from the line of scrimmage. The defense uses one rusher |
| QB run | The QB may not run past the line of scrimmage |
| Forward passes | One per play, thrown from behind the line of scrimmage |
| No-run zones | 5 yards before midfield and 5 yards before the goal line (marked with dashed yellow lines) |
| Contact | None. No tackling, blocking or pushing. Players keep soft separation, and the carrier is never body-checked |
| Down by flag pull | The ball is spotted where the carrier is when the flag comes off |
| Scoring | Touchdown 6. Conversion 1 point from the 5 or 2 points from the 12. Safety 2. A returned conversion interception scores 2 for the defense |
| Incomplete pass | Ball dead at the previous spot, loss of down |
| Interception | Returned live. A return into the end zone is a pick six |
| Out of bounds | Ball dead where the carrier crossed the sideline |
| Halves | 2 halves, the second starts with the other team's possession |

## Arcade interpretations and MVP simplifications

1. **The QB moves forward on his own.** As requested in the design, the controlled player always
   moves forward. The QB drifts forward at a slow "pocket" speed (1.4 yd/s) and stops on his own
   1 yard behind the line of scrimmage, so the official no-QB-run rule can never be broken by accident.
   `qbMayCrossLos: true` turns this off. If the QB then crosses the line before throwing, the play is
   whistled dead as an illegal run.
2. **Rush delay.** The rusher waits 1.6 s after the snap before attacking (similar to a rec-league
   count). Without it the QB would be sacked before receivers finish their breaks. Set with `rushDelaySeconds`.
3. **No run plays.** Every play is a pass play (QB → receiver), so the no-run zones never block a
   play. They are drawn on the field and stored in the field model for when handoffs are added.
4. **CPU possessions are simulated.** When the opponent has the ball, the game simulates their drive
   play by play with the same downs rules and shows a summary (plays, yards, time, result, conversion).
   The user plays offense only. Live defense is the next big feature to add.
5. **Clock.** The game clock runs in real time during live plays. Each play also runs off 15 s
   (6 s after an incomplete pass), and CPU plays take 25 s each. Halves are 8:00. All values are configurable.
6. **Interception spot.** If the return ends without a score, the intercepting team starts its
   drive at its own 5, like every possession in this format.
7. **Conversion interceptions** are returned live. A return to the end zone scores 2 for the defense.
8. **Ties** stay ties. There is no overtime yet.
9. **Flag guarding, diving, stripping, laterals, handoffs and penalties** other than illegal QB run
   and the pass clock are not modelled yet.
10. **Defensive play calls.** Each play the defense picks man coverage (one rusher, four
    man-to-man) or a Cover 2 zone (one rusher, two deep halves, two underneath zones). The current
    call is shown before the snap as `DEF: MAN` or `DEF: ZONE`.

## How plays are decided

- **Catching.** Once the ball is low enough (under 2.5 yd, the height of a player's hands) and within
  1.05 yd of a player, that player tries to catch it. The chance depends on the catching attribute,
  distance to the ball and whether a defender is within 1.4 yd. A defender can intercept (based on
  his hands and distance) or break the pass up. A ball thrown over everyone's reach lands incomplete.
- **Flag pulls.** A defender within 0.95 yd attempts a pull. Success depends on his pulling
  attribute, the angle (head-on attempts are harder) and distance. **Dipping halves** the chance
  and a **spin multiplies it by 0.4**, but neither makes the carrier immune. A missed pull makes the
  defender stumble for 0.4 s.
- **Dipping energy.** It drains at 0.5 per second (about 2 s from full), regenerates at 0.3 per second
  after a 0.4 s pause, and cannot start below 12%. While dipping the carrier runs at 82% speed.
- **Spin.** Lasts 0.42 s, gives a 15% speed burst and a 1.6 yd sidestep away from the nearest
  defender, with a 1.4 s cooldown.
