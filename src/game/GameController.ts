import { ATTRIBUTE_EFFECTS, fatigueFor, withFatigue } from './config/attributes';
import type { Attributes } from './sim/types';
import { DEFAULT_RULES, type RulesConfig } from './config/rules';
import { TUNING } from './config/tuning';
import { DEFAULT_GESTURES, GestureRecognizer, type GestureEvent } from './input/GestureRecognizer';
import { Match, formatClock, type NextStep, type PlayOutcome } from './sim/Match';
import { clamp, type Vec2 } from './sim/math';
import { ALL_CALLS, PLAY_CALLS, RUN_CALLS, defenseLabel, pickPlayCall, playKind } from './sim/playbook';
import { Rng } from './sim/rng';
import { Simulation } from './sim/Simulation';
import { TEAMS, type RosterEntry } from './sim/teams';
import type { DefenseRole, OffenseRole, PlayCall, SimEvent } from './sim/types';
import { MatchStatsTracker, type PlayerStats } from './career/stats';
import { LESSONS, Tutorial } from './career/tutorial';
import type { CoachingLog, MatchCoaching, PlayContext } from './career/coaching/playcalling';
import { Store, type CoinSide, type CoinToss, type GameMode, type Screen } from '../ui/store';
import type { MatchLooks } from './render/looks';

/** A career game or the tutorial: the user's lineup, team names and opponent strength. */
export interface CareerGameSetup {
  offense: RosterEntry<OffenseRole>[];
  /** The roster's second-best quarterback: he plays the 2ND QB spot on double QB plays. */
  qb2?: RosterEntry<OffenseRole>;
  /** Opponent defense; the built-in defense when missing. */
  defense?: RosterEntry<DefenseRole>[];
  /** Lineup role -> library player id. */
  roleToId: Record<string, string>;
  /** Library player id -> weight for crediting simulated defensive plays. */
  defenseWeights: Record<string, number>;
  home: { name: string; abbr: string };
  away: { name: string; abbr: string; strength: number };
  /** Coaching staff decisions for this match (OC play calls, opponent defense, DC in CPU drives). */
  coaching?: MatchCoaching;
  /** Kits, player looks and stadium for the renderer. */
  looks?: MatchLooks;
}

export interface CareerGameResult {
  opponent: string;
  home: number;
  away: number;
  stats: Record<string, PlayerStats>;
  coaching?: CoachingLog;
}

/**
 * Orchestrates the game: owns the Match (score, downs, clock), the current play
 * Simulation, gesture input and the UI store. Has no rendering code; the Phaser
 * scene reads from it and the React UI calls its actions.
 */
export class GameController {
  readonly store: Store;
  readonly gestures: GestureRecognizer;
  match: Match;
  sim: Simulation;
  selectedPlay = 0;
  /** Current aim drag in CSS px, or null when not aiming. */
  aim: { dx: number; dy: number } | null = null;
  private rng: Rng;
  private acc = 0;
  private steerAnchor: number | null = null;
  private outcome: PlayOutcome | null = null;
  private pendingNext: NextStep = 'presnap';
  private fx: SimEvent[] = [];
  private screen: Screen = 'menu';
  private paused = false;
  private mode: GameMode = 'exhibition';
  private careerGame: CareerGameSetup | null = null;
  private tracker: MatchStatsTracker | null = null;
  private tutorial: Tutorial | null = null;
  private tutorialCatchX: number | null = null;
  /** Set by the renderer: the handoff target under a tap (screen px), or null. */
  pickHandoffTarget: ((x: number, y: number) => number | null) | null = null;
  /** Called when a career game reaches CONTINUE on the final screen. */
  onCareerEnd: ((r: CareerGameResult) => void) | null = null;
  /** Called when the tutorial is finished or skipped. */
  onTutorialEnd: ((r: { skipped: boolean; lessons: string[] }) => void) | null = null;

  constructor(
    readonly rules: RulesConfig = DEFAULT_RULES,
    seed = Date.now(),
  ) {
    this.rng = new Rng(seed);
    this.match = new Match(rules, this.rng);
    this.sim = this.createSim();
    this.gestures = new GestureRecognizer(
      (e) => this.handleGesture(e),
      () => this.screen === 'live' && this.canAim(),
      DEFAULT_GESTURES,
    );
    this.store = new Store({
      screen: 'menu',
      homeName: TEAMS.home.name,
      awayName: TEAMS.away.name,
      homeAbbr: TEAMS.home.abbr,
      awayAbbr: TEAMS.away.abbr,
      homeScore: 0,
      awayScore: 0,
      half: 1,
      clockText: formatClock(rules.periodLengthSeconds),
      downText: '',
      ballOnText: '',
      playNames: ALL_CALLS.map((p) => p.name),
      selectedPlay: this.selectedPlay,
      playKinds: ALL_CALLS.map(playKind),
      playAllowed: ALL_CALLS.map(() => true),
      playLocked: false,
      passNote: null,
      defenseLabel: '',
      isSet: false,
      isConversion: false,
      energy: 100,
      dipping: false,
      passClock: null,
      carrierLabel: '',
      result: null,
      summary: null,
      conversionOptions: rules.conversions.map((c) => c.label),
      paused: false,
      mode: 'exhibition',
      tutorial: null,
      tutorialReplay: false,
      coachNote: null,
      coin: null,
    });
    this.pushHud();
  }

  get currentScreen(): Screen {
    return this.screen;
  }

  // ------------------------------------------------------------ UI actions

  newGame(): void {
    this.paused = false;
    this.store.set({ paused: false });
    const cg = this.careerGame;
    this.match = new Match(cg ? { ...this.rules, cpuDriveStrength: cg.away.strength } : this.rules, this.rng);
    this.match.awayName = cg ? cg.away.name : TEAMS.away.name;
    this.store.set({
      homeName: cg ? cg.home.name : TEAMS.home.name,
      homeAbbr: cg ? cg.home.abbr : TEAMS.home.abbr,
      awayName: cg ? cg.away.name : TEAMS.away.name,
      awayAbbr: cg ? cg.away.abbr : TEAMS.away.abbr,
    });
    if (this.mode === 'career' && cg) this.tracker = new MatchStatsTracker(cg.roleToId, cg.defenseWeights);
    this.fatigue.clear();
    this.fatigueHalf = 1;
    this.outcome = null;
    // The tutorial starts at once; real games start with the coin toss.
    if (this.mode === 'tutorial') {
      this.startPlay();
      return;
    }
    this.coin = null;
    this.store.set({ coin: null });
    this.gestures.reset();
    this.aim = null;
    this.gestures.attackSign = 1;
    // Players line up behind the coin toss card (no play is called yet).
    this.sim = new Simulation(this.rules, this.match.setupFor(ALL_CALLS[0], this.rng.int(1e9)), 1, { offense: this.careerGame?.offense, defense: this.careerGame?.defense });
    this.setScreen('coinToss');
  }

  private coin: CoinToss | null = null;

  /** Coin toss: you call heads or tails; the coin is decided at once (the UI animates the spin). */
  callCoin(call: CoinSide): void {
    if (this.screen !== 'coinToss' || this.coin) return;
    const result: CoinSide = this.rng.chance(0.5) ? 'heads' : 'tails';
    this.coin = {
      call,
      result,
      won: result === call,
      // When you lose, the opponent decides who has the ball first (usually takes it).
      cpuBallFirst: this.rng.chance(0.6),
      // When you win, the opponent picks the ends.
      cpuDir: this.rng.chance(0.5) ? 1 : -1,
    };
    this.store.set({ coin: { ...this.coin } });
  }

  /** The toss winner's choice: yours (ball in the 1st or 2nd half) when you won, the end you attack first when you lost. */
  decideCoin(choice: { ballFirst?: boolean; dir?: 1 | -1 }): void {
    const c = this.coin;
    if (this.screen !== 'coinToss' || !c) return;
    const homeBallFirst = c.won ? choice.ballFirst : !c.cpuBallFirst;
    const homeDir = c.won ? c.cpuDir : choice.dir;
    if (homeBallFirst === undefined || homeDir === undefined) return;
    this.match.setKickoff(homeBallFirst, homeDir);
    this.coin = null;
    this.store.set({ coin: null });
    if (homeBallFirst) this.startPlay();
    else this.runCpuDrive();
  }

  /** Exhibition game with the built-in teams (the main menu's PLAY). */
  startExhibition(): void {
    this.setMode('exhibition', null);
    this.newGame();
  }

  /** A career game with the user's lineup. XP is handed out through onCareerEnd. */
  startCareerGame(setup: CareerGameSetup): void {
    this.setMode('career', setup);
    this.newGame();
  }

  /** The guided tutorial, played with the user's lineup in real plays (`only`: replay just these lessons). */
  startTutorial(setup: CareerGameSetup, only?: string[]): void {
    this.setMode('tutorial', setup);
    this.tutorial = new Tutorial(only);
    this.store.set({ tutorialReplay: !!only?.length });
    this.newGame();
  }

  /** CONTINUE on a career game's final screen: reports the stats and returns to the menu. */
  finishCareerGame(): void {
    if (this.mode !== 'career' || !this.careerGame || this.screen !== 'final') return;
    const result: CareerGameResult = {
      opponent: this.careerGame.away.name,
      home: this.match.homeScore,
      away: this.match.awayScore,
      stats: this.tracker?.stats ?? {},
      coaching: this.careerGame.coaching?.log,
    };
    this.toMenu();
    this.onCareerEnd?.(result);
  }

  /** Ends the tutorial (finished or skipped) and returns to the menu. */
  finishTutorial(skipped: boolean): void {
    if (this.mode !== 'tutorial' || !this.tutorial) return;
    const lessons = [...this.tutorial.completed];
    this.toMenu();
    this.onTutorialEnd?.({ skipped, lessons });
  }

  private setMode(mode: GameMode, setup: CareerGameSetup | null): void {
    this.mode = mode;
    this.careerGame = setup;
    this.tracker = null;
    this.tutorial = null;
    this.store.set({ mode, tutorial: null });
  }

  /** The current lesson comes after the first running lesson, so runs have been taught. */
  private tutorialRunsLearned(): boolean {
    const l = this.tutorial?.lesson;
    const first = LESSONS.findIndex((x) => x.id === 'run');
    return !!l && LESSONS.indexOf(l) >= first;
  }

  /** The running lessons are done: the tutorial may call handoff plays by itself (the user picks them in those lessons). */
  private tutorialRunsCalled(): boolean {
    const l = this.tutorial?.lesson;
    return !!l && LESSONS.indexOf(l) > LESSONS.findIndex((x) => x.id === 'lane');
  }

  /** The kind of play the user picked this play, if any (tutorial: "pick a running / double QB play" steps). */
  private userPicked: ReturnType<typeof playKind> | null = null;

  private tutorialSignal(sig: Parameters<Tutorial['signal']>[0]): void {
    if (this.tutorial?.signal(sig)) this.pushTutorial();
  }

  private pushTutorial(): void {
    const t = this.tutorial;
    const l = t?.lesson;
    this.store.set({
      tutorial: t && l ? { step: t.index + 1, total: t.lessons.length, title: l.title, text: l.text, done: t.justDone, steps: l.done.length > 1 ? `${l.done.filter((x) => t.progress.has(x)).length}/${l.done.length}` : null } : null,
    });
  }

  /** Freezes the game (pause menu). */
  pause(): void {
    if (this.screen === 'menu' || this.paused) return;
    this.paused = true;
    this.gestures.reset();
    this.sim.dipHeld = false;
    this.aim = null;
    this.store.set({ paused: true });
  }

  resume(): void {
    this.paused = false;
    this.store.set({ paused: false });
  }

  /** Abandons the current game and returns to the main menu. */
  toMenu(): void {
    this.paused = false;
    this.gestures.reset();
    this.aim = null;
    this.outcome = null;
    this.match = new Match(this.rules, this.rng);
    this.sim = this.createSim();
    this.fx = [];
    this.store.set({ paused: false, result: null, summary: null });
    this.setMode('exhibition', null);
    this.setScreen('menu');
  }

  /** Plays that may be called now: runs and double QB plays (which include a pitch) are not allowed in a no-run zone. */
  playAllowed(i: number): boolean {
    const call = ALL_CALLS[i];
    if (!call || (playKind(call) !== 'pass' && !this.match.runAllowed())) return false;
    // Tutorial: no runs or double QB plays before the lessons that teach them.
    if (this.tutorial && playKind(call) !== 'pass' && !this.tutorialRunsLearned()) return false;
    // Career: only plays in your OC's playbook.
    const book = this.activeCoaching()?.playbook();
    return !book || book.includes(call.name);
  }

  /** The user's own play call before the snap (overrides the OC's call). */
  selectPlay(i: number): boolean {
    if (this.screen !== 'presnap' || this.sim.phase !== 'presnap' || !this.playAllowed(i) || this.tutorial?.lesson?.play) return false;
    this.selectedPlay = clamp(i, 0, ALL_CALLS.length - 1);
    const off = this.tired('home', this.offenseFor(ALL_CALLS[this.selectedPlay]));
    if (off) this.sim.setOffense(off);
    this.sim.setPlayCall(ALL_CALLS[this.selectedPlay]);
    this.userPicked = playKind(ALL_CALLS[this.selectedPlay]);
    this.activeCoaching()?.userCalled();
    this.store.set({ selectedPlay: this.selectedPlay, coachNote: null });
    return true;
  }

  /** The user's passer has (or the QB is receiving) the ball in the pocket: drags aim a pass. */
  canAim(): boolean {
    const sim = this.sim;
    if (sim.phase !== 'live' || sim.handoff) return false;
    if (sim.ball.state === 'snap') {
      const qb = sim.qb();
      return !!qb && sim.controlledId === qb.id;
    }
    return sim.canThrow();
  }

  /** Teammates with a handoff arrow right now (the user's QB has the ball). */
  handoffTargets(): number[] {
    const sim = this.sim;
    const qb = sim.qb();
    if (this.screen !== 'live' || !qb || sim.controlledId !== qb.id) return [];
    return sim.handoffTargets().map((p) => p.id);
  }

  /**
   * Pass arrows: the second QB (or pitch man) for the QB, the QB for the second QB.
   * `legal`: the rules allow that pass now; `forward`: it would be the play's forward pass.
   */
  pitchTargets(): { id: number; legal: boolean; forward: boolean; reason: string | null }[] {
    const sim = this.sim;
    const p = sim.pitcher();
    if (this.screen !== 'live' || !p || sim.controlledId !== p.id) return [];
    return sim.pitchTargets().map((r) => {
      const leg = sim.passLegality(sim.pitchPoint(r), p);
      return { id: r.id, legal: leg.ok, forward: leg.forward, reason: leg.reason };
    });
  }

  /** Tap on an arrow: a pass arrow throws to him, a handoff arrow hands off. */
  tapArrow(targetId: number): boolean {
    const sim = this.sim;
    if (this.screen !== 'live') return false;
    // Double QB play: tapping the 2nd QB before the pass back is the pass back itself (it goes
    // the moment he is behind the QB), never a handoff to him.
    if (sim.autoPitch === 'pending' && sim.secondQb()?.id === targetId) return true;
    if (!sim.handoff && sim.pitchTargets().some((r) => r.id === targetId)) {
      const ok = sim.requestPitch(targetId);
      this.aim = null;
      sim.aimTarget = null;
      return ok;
    }
    return this.tapHandoff(targetId);
  }

  /** Tap on a handoff arrow: hand off to that teammate (tap the same one again to call it off). */
  tapHandoff(targetId: number): boolean {
    const sim = this.sim;
    if (this.screen !== 'live') return false;
    if (sim.handoff) return sim.handoff.targetId === targetId && sim.cancelHandoff();
    if (!sim.requestHandoff(targetId)) return false;
    this.aim = null;
    sim.aimTarget = null;
    return true;
  }

  /** A hard drawn play confused someone: say who, so a broken route is not a mystery. */
  private lostNote(sim: Simulation): string {
    const names = sim.lostIds.map((id) => sim.players.find((p) => p.id === id)?.role ?? '?');
    return `${names.join(' & ')} FORGOT ${names.length > 1 ? 'THEIR ROUTES' : 'HIS ROUTE'}`;
  }

  snap(): boolean {
    if (this.screen !== 'presnap') return false;
    this.sim.snap();
    // Tutorial: the automatic pass to the 2ND QB is never dropped, so a lesson is not lost before it starts.
    if (this.tutorial) this.sim.surePitches = true;
    const kind = playKind(this.sim.setup.playCall);
    if (this.userPicked === kind && kind === 'run') this.tutorialSignal('pickRun');
    if (this.userPicked === kind && kind === 'doubleQb') this.tutorialSignal('pickDqb');
    this.acc = 0;
    this.setScreen('live');
    return true;
  }

  /** "Next play" / "Continue" on the result card. */
  advance(): void {
    const next = this.outcome?.next ?? 'presnap';
    this.outcome = null;
    this.goTo(next);
  }

  chooseConversion(i: number): void {
    const opt = this.rules.conversions[i];
    if (!opt || this.screen !== 'conversion') return;
    this.match.startConversion(opt);
    this.startPlay();
  }

  /** Continue from the CPU drive summary or halftime. */
  continueSummary(): void {
    if (this.screen === 'halftime') {
      // The teams switch ends; whoever did not have the ball first starts the second half.
      this.match.startSecondHalf();
      if (this.match.homeBallFirst) this.runCpuDrive();
      else this.startPlay();
      return;
    }
    this.goTo(this.pendingNext);
  }

  // ------------------------------------------------------------ input

  pointerDown(id: number, x: number, y: number, t: number): void {
    if (this.paused) return;
    // Any touch snaps the ball, and the same touch carries on as a gesture
    // (so you can snap and immediately pull back to aim, hold to dip, etc.).
    if (this.screen === 'presnap') this.snap();
    if (this.screen === 'live') this.gestures.down(id, x, y, t);
  }
  pointerMove(id: number, x: number, y: number, t: number): void {
    this.gestures.move(id, x, y, t);
  }
  pointerUp(id: number, x: number, y: number, t: number): void {
    this.gestures.up(id, x, y, t);
  }

  handleGesture(e: GestureEvent): void {
    const sim = this.sim;
    const lat = TUNING.lateral;
    if (this.screen === 'presnap') {
      if (e.type === 'tap') this.snap();
      return;
    }
    if (this.screen !== 'live') return;
    switch (e.type) {
      case 'lateral': {
        this.tutorialSignal('move');
        if (sim.runnerId !== null && sim.controlledId === sim.runnerId) this.tutorialSignal('runSteer');
        const yards = Math.sign(e.dy) * clamp(Math.abs(e.dy) * lat.swipeYardsPerPx, lat.minSwipeYards, lat.maxSwipeYards);
        sim.nudgeLateral(yards);
        break;
      }
      case 'spin': {
        // A forward swipe: the second QB tucks the ball and runs (never the starting QB, who spins).
        const tuck = sim.canTuck();
        if (tuck.ok) sim.requestTuck();
        else if (tuck.reason && sim.controlledId === sim.passer()?.id) sim.illegalPass = { reason: tuck.reason, time: sim.time };
        else sim.requestSpin();
        break;
      }
      case 'dipStart':
        sim.dipHeld = true;
        break;
      case 'dipEnd':
        sim.dipHeld = false;
        break;
      case 'aimStart':
        this.aim = { dx: 0, dy: 0 };
        break;
      case 'aimUpdate':
        this.aim = { dx: e.dx, dy: e.dy };
        sim.aimTarget = this.aimTarget();
        break;
      case 'aimRelease':
        this.aim = { dx: e.dx, dy: e.dy };
        {
          const target = this.aimTarget();
          if (target) sim.throwTo(target);
        }
        this.aim = null;
        sim.aimTarget = null;
        break;
      case 'aimCancel':
        this.aim = null;
        sim.aimTarget = null;
        break;
      case 'steerStart':
        this.steerAnchor = sim.controlled()?.lateralTarget ?? null;
        break;
      case 'steer':
        if (this.steerAnchor !== null) sim.setLateralTarget(this.steerAnchor + e.dy * lat.steerYardsPerPx);
        if (Math.abs(e.dy) > 12) {
          this.tutorialSignal('move');
          if (sim.runnerId !== null && sim.controlledId === sim.runnerId) this.tutorialSignal('runSteer');
        }
        break;
      case 'steerEnd':
        this.steerAnchor = null;
        break;
      case 'tap': {
        const id = this.pickHandoffTarget?.(e.x, e.y) ?? null;
        if (id !== null) this.tapArrow(id);
        break;
      }
    }
  }

  /**
   * World-space aim point from the current drag. Slingshot style: pulling the
   * finger back (and down) aims the ball forward (and up).
   */
  aimTarget(): Vec2 | null {
    const qb = this.sim.passer() ?? this.sim.qb();
    if (!qb || !this.aim) return null;
    const k = TUNING.pass.aimYardsPerPx;
    return this.sim.clampAim({
      x: qb.pos.x - this.aim.dx * k * DEFAULT_GESTURES.forwardSign,
      y: qb.pos.y - this.aim.dy * k,
    });
  }

  aimPreview(): ReturnType<Simulation['previewThrow']> {
    const t = this.aimTarget();
    return t ? this.sim.previewThrow(t) : null;
  }

  /** Visual effects events for the renderer since the last call. */
  consumeFx(): SimEvent[] {
    const f = this.fx;
    this.fx = [];
    return f;
  }

  // ------------------------------------------------------------ frame update

  update(dt: number, nowMs: number): void {
    if (this.paused) return;
    this.gestures.update(nowMs);
    const step = 1 / TUNING.stepHz;
    this.acc = Math.min(this.acc + dt * TUNING.gameSpeed, 0.25);
    while (this.acc >= step) {
      const wasLive = this.sim.phase === 'live';
      this.sim.step(step);
      // The tutorial clock stands still so there is time to learn.
      if (wasLive && this.screen === 'live' && !this.tutorial) this.match.tick(step);
      this.acc -= step;
    }
    const sim0 = this.sim;
    for (const e of this.sim.drainEvents()) {
      this.fx.push(e);
      this.tracker?.onEvent(e, this.sim);
      if (this.tutorial) this.tutorialEvent(e);
      if (e.type === 'dead' || e.type === 'throw') {
        if (e.type === 'dead') this.gestures.reset();
        this.aim = null;
      }
      if (e.type === 'handoffStart') {
        // The handoff takes over the QB: end any aim or steer in progress.
        this.aim = null;
        this.steerAnchor = null;
        sim0.dipHeld = false;
      }
      if (e.type === 'controlTransfer' || e.type === 'interception') {
        this.steerAnchor = null;
        if (e.type === 'interception') this.gestures.reset();
      }
    }
    if (this.tutorial && this.screen === 'live' && this.sim.controlled()?.dipping) this.tutorialSignal('dip');
    if (this.screen === 'live' && this.sim.phase === 'dead' && this.sim.deadTime >= TUNING.deadBallDelay && this.sim.result) {
      const coaching = this.activeCoaching();
      if (coaching) {
        const r = this.sim.result;
        const lost = r.kind === 'incomplete' || r.kind === 'passClock' || r.kind === 'illegalRun' || r.intercepted;
        const gained = lost ? 0 : Math.round((r.spotX - this.sim.setup.los) * this.match.field.dir('home'));
        coaching.afterPlay(gained, r.kind === 'touchdown' && r.team === 'home');
      }
      this.addFatigue(this.sim);
      this.outcome = this.match.resolve(this.sim.result);
      if (this.tutorial) {
        // Tutorial plays never hand the ball over: every play starts a fresh one.
        this.outcome = { ...this.outcome, next: 'presnap' };
        if (this.tutorial.justDone) this.outcome = { ...this.outcome, title: `${this.tutorial.justDone} ✓`, detail: 'Lesson complete!', tone: 'good' };
      }
      this.store.set({ result: { title: this.outcome.title, detail: this.outcome.detail, tone: this.outcome.tone } });
      this.setScreen('result');
    }
    this.pushHud();
  }

  /** Kits, player looks and stadium of the current career game or tutorial (null in exhibition). */
  get matchLooks(): MatchLooks | null {
    return this.mode === 'exhibition' ? null : (this.careerGame?.looks ?? null);
  }

  // ------------------------------------------------------------ internals

  /** Coaching for the current game (career games only). */
  private activeCoaching(): MatchCoaching | null {
    return this.mode === 'career' ? (this.careerGame?.coaching ?? null) : null;
  }

  private playContext(): PlayContext {
    const m = this.match;
    const dir = m.field.dir('home');
    return {
      down: m.down,
      toGo: Math.max(0, (m.lineToGain - m.los) * dir),
      toGoal: Math.max(0, (m.field.attackGoal('home') - m.los) * dir),
      clock: m.clock,
      half: m.half,
      scoreDiff: m.homeScore - m.awayScore,
      conversion: m.conversion !== null,
    };
  }

  private createSim(): Simulation {
    // The game calls the play: a run play 40% of the time where runs are legal, otherwise a pass
    // play; a random one of its kind, never the same twice in a row.
    const runAllowed = this.match.runAllowed();
    const pick = pickPlayCall(this.rng, runAllowed, TUNING.playCalling.runShare, this.selectedPlay);
    let next = pick.index;
    // In a career game the opponent's coach calls their defense and your OC calls the play.
    const coaching = this.activeCoaching();
    let defense: ReturnType<MatchCoaching['opponentDefense']> | undefined;
    let coachNote: string | null = null;
    if (coaching) {
      defense = coaching.opponentDefense();
    }
    // Your OC calls the play from his playbook: passes, runs and double QB plays (no runs or pitches in a no-run zone).
    if (coaching && defense) {
      const available = ALL_CALLS.filter((c) => runAllowed || playKind(c) === 'pass').map((p) => p.name);
      const call = coaching.callPlay(this.playContext(), defense, available);
      const i = call ? ALL_CALLS.findIndex((p) => p.name === call.play) : -1;
      if (call && i >= 0) {
        next = i;
        coachNote = call.note;
      }
    }
    // Tutorial: the lesson's play, otherwise a pass play (handoff runs too, once the running lessons are reached).
    const lesson = this.tutorial?.lesson;
    if (lesson?.play) next = Math.max(0, ALL_CALLS.findIndex((p) => p.name === lesson.play));
    else if (this.tutorial) {
      const pool = [...PLAY_CALLS, ...(runAllowed && this.tutorialRunsCalled() ? RUN_CALLS : [])];
      next = ALL_CALLS.indexOf(pool[this.rng.int(pool.length)]);
    }
    this.selectedPlay = next;
    this.userPicked = null;
    this.store?.set({ selectedPlay: next, coachNote, playKinds: ALL_CALLS.map(playKind), playAllowed: ALL_CALLS.map((_, i) => this.playAllowed(i)), playLocked: !!lesson?.play });
    const setup = this.match.setupFor(ALL_CALLS[next], this.rng.int(1e9), defense);
    this.restAtBreaks();
    return new Simulation(this.rules, setup, 1, { offense: this.tired('home', this.offenseFor(ALL_CALLS[next])), defense: this.tired('away', this.careerGame?.defense) });
  }

  private tired<R extends string>(side: 'home' | 'away', list?: { role: R; number: number; name: string; attrs: Attributes; look?: string }[]) {
    return list?.map((e) => ({ ...e, attrs: withFatigue(e.attrs, this.fatigue.get(`${side}:${e.number}`) ?? 0) }));
  }

  /**
   * Your lineup for a play call. On a double QB play the roster's second-best QB moves into
   * the 2ND QB spot: a starter swaps spots with whoever was there, a bench player comes on for him.
   */
  private offenseFor(call: PlayCall): RosterEntry<OffenseRole>[] | undefined {
    const base = this.careerGame?.offense;
    const q2 = this.careerGame?.qb2;
    if (!base || !q2 || !call.qb2) return base;
    const spot = call.qb2;
    const at = base.find((e) => e.role === spot);
    const mine = base.find((e) => e.look === q2.look);
    if (mine?.role === spot) return base;
    return base.map((e) => {
      if (e.role === spot) return mine ? { ...e, role: mine.role } : { ...q2, role: spot };
      if (mine && e === mine && at) return { ...e, role: spot };
      return e;
    });
  }

  /** Tiredness per player (`home:7`), 0..1, carried from play to play within a game. */
  private fatigue = new Map<string, number>();
  private fatigueHalf = 1;

  /** Current fatigue of a player (for tests and the HUD). */
  fatigueOf(side: 'home' | 'away', number: number): number {
    return this.fatigue.get(`${side}:${number}`) ?? 0;
  }

  /** Players get tired by how far they ran this play, then recover a part before the next one. */
  private addFatigue(sim: Simulation): void {
    const keep = ATTRIBUTE_EFFECTS.fatigue.keepBetweenPlays;
    for (const p of sim.players) {
      if (p.attrs.stamina === undefined) continue;
      const k = `${p.team}:${p.number}`;
      this.fatigue.set(k, Math.min(1, ((this.fatigue.get(k) ?? 0) + fatigueFor(p.distRun ?? 0, p.attrs.stamina)) * keep));
    }
  }

  /** Extra rest at quarter breaks; halftime recovers everyone. */
  private restAtBreaks(): void {
    const q = this.match.half;
    if (q === this.fatigueHalf) return;
    if (this.fatigueHalf <= this.rules.halftimeAfter && q > this.rules.halftimeAfter) this.fatigue.clear();
    else for (const [k, v] of this.fatigue) this.fatigue.set(k, v * ATTRIBUTE_EFFECTS.fatigue.keepAtQuarterBreak);
    this.fatigueHalf = q;
  }

  private startPlay(): void {
    if (this.tutorial) {
      this.tutorial.nextPlay();
      this.tutorialCatchX = null;
      if (this.tutorial.finished) {
        this.pushTutorial();
        this.setScreen('tutorialDone');
        return;
      }
      const l = this.tutorial.lesson!;
      this.match.startHomeDrive();
      this.match.clock = this.rules.periodLengthSeconds;
      if (l.yardsToGoal) {
        const goal = this.match.field.attackGoal('home');
        this.match.los = goal - this.match.field.dir('home') * l.yardsToGoal;
        this.match.lineToGain = goal;
      }
      this.pushTutorial();
    }
    this.gestures.reset();
    this.gestures.attackSign = this.match.field.dir('home');
    this.aim = null;
    this.steerAnchor = null;
    this.sim = this.createSim();
    this.fx = [];
    this.setScreen('presnap');
  }

  private goTo(next: NextStep): void {
    switch (next) {
      case 'presnap':
        this.startPlay();
        break;
      case 'conversion':
        this.setScreen('conversion');
        break;
      case 'cpuDrive':
        this.runCpuDrive();
        break;
      case 'halftime':
        this.store.set({
          summary: {
            title: 'HALFTIME',
            lines: [`Teams switch ends. ${this.match.homeBallFirst ? `${this.match.awayName.toUpperCase()} get the ball first.` : 'You get the ball first.'}`],
            tone: 'neutral',
            button: 'START 2ND HALF',
          },
        });
        this.setScreen('halftime');
        break;
      case 'final':
        this.setScreen('final');
        break;
    }
  }

  private tutorialEvent(e: SimEvent): void {
    const sim = this.sim;
    if (e.type === 'spin') this.tutorialSignal('spin');
    else if (e.type === 'throw') this.tutorialSignal('throw');
    else if (e.type === 'handoff') this.tutorialSignal('handoff');
    else if (e.type === 'tuck' && sim.byId(e.playerId) === sim.secondQb()) this.tutorialSignal('qb2Run');
    else if (e.type === 'catch' && sim.byId(e.playerId)?.team === 'home') {
      const catcher = sim.byId(e.playerId)!;
      const thrower = sim.byId(sim.ball.throwerId);
      const last = sim.passes[sim.passes.length - 1];
      const q2 = sim.secondQb();
      if (q2 && catcher === q2 && thrower?.role === 'QB') this.tutorialSignal('toQb2');
      // Only a backward pass back counts (the lesson teaches that backward passes are always legal).
      else if (q2 && thrower === q2 && catcher.role === 'QB') {
        if (!last?.forward) this.tutorialSignal('backToQb1');
      }
      else if (q2 && thrower === q2 && last?.forward) this.tutorialSignal('qb2Catch');
      if (last?.forward) {
        this.tutorialCatchX = catcher.pos.x;
        this.tutorialSignal('catch');
      }
    } else if (e.type === 'touchdown' && sim.byId(e.playerId)?.team === 'home') this.tutorialSignal('touchdown');
    else if (e.type === 'dead') {
      const dir = sim.field.dir('home');
      if (e.result.completed && this.tutorialCatchX !== null && (e.result.spotX - this.tutorialCatchX) * dir >= 3) this.tutorialSignal('yac');
      const ran = !sim.forwardPassUsed && sim.passes.length + (sim.runnerId !== null ? 1 : 0) > 0;
      if (ran && e.result.team === 'home' && !e.result.intercepted && (e.result.spotX - sim.setup.los) * dir >= 3 && e.result.kind !== 'fumble') this.tutorialSignal('runGain');
      this.tutorialSignal('playEnd');
    }
  }

  private runCpuDrive(): void {
    // The opponent's drive is a breather for your offense players.
    for (const [k, v] of this.fatigue) if (k.startsWith('home:')) this.fatigue.set(k, v * ATTRIBUTE_EFFECTS.fatigue.keepBetweenPlays);
    const s = this.match.simulateCpuDrive(this.activeCoaching() ?? undefined);
    this.tracker?.onCpuDrive(s);
    this.pendingNext = s.next;
    this.store.set({
      summary: { title: s.title, lines: s.lines, tone: s.tone, button: s.next === 'presnap' ? 'YOUR BALL' : 'CONTINUE' },
    });
    this.setScreen('cpuDrive');
  }

  private setScreen(s: Screen): void {
    this.screen = s;
    this.store.set({ screen: s });
  }

  private pushHud(): void {
    const m = this.match;
    const sim = this.sim;
    const c = sim.controlled();
    const passClock =
      this.screen === 'live' && sim.phase === 'live' && sim.isQbPhase()
        ? Math.max(0, Math.ceil(this.rules.passClockSeconds - sim.time))
        : null;
    this.store.set({
      homeScore: m.homeScore,
      awayScore: m.awayScore,
      half: m.half,
      clockText: formatClock(m.clock),
      downText: m.downText(),
      ballOnText: m.ballOnText(),
      isConversion: m.conversion !== null,
      defenseLabel: defenseLabel(sim.setup.defenseCall),
      isSet: sim.isSet(),
      energy: Math.round(sim.energy * 50) * 2,
      dipping: !!c?.dipping,
      passClock,
      carrierLabel: c ? `${c.role === 'QB' ? 'QB ' : c === sim.secondQb() ? '2ND QB ' : ''}#${c.number} ${c.name.toUpperCase()}` : '',
      passNote: this.screen === 'live' && sim.illegalPass && sim.time - sim.illegalPass.time < 2 ? sim.illegalPass.reason : this.screen === 'live' && sim.lostIds.length && sim.time < 2.5 ? this.lostNote(sim) : null,
    });
  }
}
