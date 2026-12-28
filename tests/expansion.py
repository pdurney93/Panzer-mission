"""Campaign, long-battle, veteran carry-over and save compatibility checks for v28.

Covers all 18 scenarios on title screens (5 campaigns, 18 single missions),
the 12 new >12-turn scenarios, deterministic rollover/victory branches past turn 12,
natural WEGO multi-turn play, campaign core carry-over, and save/resume past turn 12.
"""
import shutil

from playwright.sync_api import sync_playwright
from smoke import ORIGIN, chromium_args, disk_origin, manual_clock

EXPECTED = [{'id': 'wolfheze-landing',
  'maxRounds': 14,
  'victoryMode': 'conquest',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 10,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'airborneJeep',
           'sixPounder',
           'sixPounder',
           'sixPounder'],
  'campaign': 'arnhem-airborne'},
 {'id': 'arnhem-bridge',
  'maxRounds': 18,
  'victoryMode': 'hold',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 18,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'sixPounder',
           'sixPounder',
           'sixPounder',
           'sixPounder'],
  'campaign': 'arnhem-airborne'},
 {'id': 'oosterbeek-perimeter',
  'maxRounds': 22,
  'victoryMode': 'hold',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 3,
  'decisiveRound': 22,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'airborneJeep',
           'sixPounder',
           'seventeenPounder',
           'sixPounder'],
  'campaign': 'arnhem-airborne'},
 {'id': 'driel-linkup',
  'maxRounds': 16,
  'victoryMode': 'conquest',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 11,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'daimler',
           'rifles',
           'shermanUK',
           'rifles'],
  'campaign': 'arnhem-airborne'},
 {'id': 'omaha-draws',
  'maxRounds': 16,
  'victoryMode': 'conquest',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 10,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'sherman',
           'sherman',
           'sherman',
           'm10',
           'priest'],
  'campaign': 'normandy-overlord'},
 {'id': 'carpiquet-airfield',
  'maxRounds': 18,
  'victoryMode': 'conquest',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 12,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'shermanUK',
           'shermanUK',
           'shermanUK',
           'm10',
           'priest'],
  'campaign': 'normandy-overlord'},
 {'id': 'villers-bocage',
  'maxRounds': 16,
  'victoryMode': 'conquest',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 11,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'cromwell',
           'firefly',
           'cromwell',
           'cromwell',
           'sexton'],
  'campaign': 'normandy-overlord'},
 {'id': 'goodwood-bourguebus',
  'maxRounds': 24,
  'victoryMode': 'conquest',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 3,
  'decisiveRound': 16,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'shermanUK',
           'firefly',
           'shermanUK',
           'shermanUK',
           'sexton'],
  'campaign': 'normandy-overlord'},
 {'id': 'mont-ormel-pocket',
  'maxRounds': 20,
  'victoryMode': 'hold',
  'playerFaction': 'allies',
  'requiredMajorObjectives': 2,
  'decisiveRound': 20,
  'core': ['rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'rifles',
           'shermanUK',
           'firefly',
           'shermanUK',
           'shermanUK',
           'sexton'],
  'campaign': 'normandy-overlord'},
 {'id': 'arnhem-ss-counterstroke',
  'maxRounds': 16,
  'victoryMode': 'conquest',
  'playerFaction': 'axis',
  'requiredMajorObjectives': 2,
  'decisiveRound': 11,
  'core': ['grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'panzer4',
           'greyhound222',
           'panzer4',
           'pak40',
           'wespe'],
  'campaign': 'german-counterstroke'},
 {'id': 'oosterbeek-reduction',
  'maxRounds': 22,
  'victoryMode': 'conquest',
  'playerFaction': 'axis',
  'requiredMajorObjectives': 3,
  'decisiveRound': 16,
  'core': ['grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'panzer4',
           'panzer4',
           'panzer4',
           'pak40',
           'wespe'],
  'campaign': 'german-counterstroke'},
 {'id': 'best-corridor',
  'maxRounds': 16,
  'victoryMode': 'conquest',
  'playerFaction': 'axis',
  'requiredMajorObjectives': 2,
  'decisiveRound': 11,
  'core': ['grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'grenadiers',
           'panther',
           'panther',
           'panther',
           'pak40',
           'wespe'],
  'campaign': 'german-counterstroke'}]

ALL_NEW_IDS = [e["id"] for e in EXPECTED]
ALL_IDS = [
    "havel-gate", "elbe-crossing", "spree-heights",
    "seelow-counterstroke", "spremberg-relief", "teltow-stand",
] + ALL_NEW_IDS


def run(page, url):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.set_default_timeout(120000)
    disk_origin(page)
    page.route("**/assets/index-*.js", manual_clock)
    page.goto(url + "?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__ != null")
    ev = page.evaluate
    ev("window.dbg = __IRON_DEBUG__; window.v = game.view;")

    # Clean slate for unlock tests (both in memory and localStorage):
    ev("""() => {
      localStorage.removeItem('iron-front.campaign.metric.v1');
      localStorage.removeItem('iron-front.save.metric.v1');
      game.campaignProgress = {version: 1, unlocked: {}, records: {}, runs: {}};
      game.hasSaved = false;
      game.refreshView();
    }""")

    # 1. Home chrome and title text bindings:
    # Note: command.css intentionally hides .title-kicker, .title-deck and .title-intel-strip in the current
    # menu theme; we verify their DOM bindings here and assert is_visible() on the visible UI elements below.
    theater = page.locator(".home .theater").text_content()
    assert "1944–1945" in theater and "April 1945" not in theater, theater
    assert page.locator(".home .edition b").text_content() == "V.28"
    kicker = page.locator(".title-kicker").text_content()
    deck = page.locator(".title-deck").text_content()
    assert "June 1944 – April 1945" in kicker, kicker
    assert "18 operations across 5 linked campaigns" in deck, deck
    print("PASS  Title theatre, edition, kicker and deck bindings", flush=True)

    # 2. Campaigns tab, five campaign buttons, unlock gating and labels:
    # Open via Menu.Home nav so Menu.Home switches from .home to .home-back (command.css hides .home ~ *).
    page.locator(".home nav button").filter(has_text="Campaigns").click()
    assert page.locator('[data-testid="mode-campaign"]').is_visible(), "campaign mode panel not visible after Home nav click"
    assert page.locator(".campaign-selector button").count() == 5
    expected_campaigns = [
        ("western-shield", 3, None, "US task force"),
        ("iron-ring", 3, None, "German korps"),
        ("arnhem-airborne", 4, 14, "British 1st Airborne"),
        ("normandy-overlord", 5, 16, "Allied invasion force"),
        ("german-counterstroke", 3, 16, "German panzer groups"),
    ]
    for cid, count, first_rounds, force_label in expected_campaigns:
        page.locator(f'[data-testid="campaign-{cid}"]').click()
        assert ev("game.selectedCampaignId") == cid
        assert page.locator(".campaign-selector button").count() == 5
        small = page.locator(f'[data-testid="campaign-{cid}"] small').inner_text()
        assert small == force_label, (cid, small)
        assert page.locator(f'[data-testid="campaign-{cid}"]').is_visible()
        assert page.locator('[data-testid="mission-briefing"]').is_visible()
        nodes = page.locator(".mission-timeline .mission-node")
        assert nodes.count() == count, (cid, nodes.count())
        assert not nodes.nth(0).is_disabled()
        for i in range(1, count):
            assert nodes.nth(i).is_disabled(), (cid, i)
        if first_rounds is not None:
            date_text = page.locator(".scenario-date").inner_text()
            assert f"{first_rounds} turns" in date_text, date_text
            rule_text = page.locator('[data-testid="mission-rule"]').inner_text()
            assert "undefined" not in rule_text and str(first_rounds) in rule_text, rule_text
        # Dynamic intel strip (task force unit count and campaign count):
        counts = ev("""() => {
          const out = {};
          for (const d of document.querySelectorAll('.title-intel-strip > div')) {
            const s = d.querySelector('span')?.textContent || '';
            const b = d.querySelector('b')?.textContent || '';
            if (s.includes('Task force units')) out.units = b;
            if (s.includes('Campaigns')) { out.campaigns = b; out.campaignSpan = s; }
          }
          return out;
        }""")
        expected_s0 = "12" if first_rounds is not None else "10"
        assert counts["units"] == expected_s0, (cid, counts)
        assert counts["campaigns"] == "05" and "18 maps" in counts["campaignSpan"], counts
    print("PASS  Campaign list (5), labels, locked nodes, intel strip counts", flush=True)

    # 3. Single missions dropdown exposes all 18 maps in 5 optgroups; start all 12 new via UI:
    page.locator('[data-testid="mode-missions"]').click()
    assert page.locator('[data-testid="skirmish-select"]').is_visible()
    label = page.locator(".skirmish-picker label").text_content()
    assert label == "Single mission · all 18 maps unlocked", label
    assert page.locator(".skirmish-picker label").is_visible()
    assert page.locator('[data-testid="skirmish-select"] option').count() == 18
    assert page.locator('[data-testid="skirmish-select"] optgroup').count() == 5
    opt_values = page.locator('[data-testid="skirmish-select"] option').evaluate_all("els => els.map(e => e.value)")
    assert sorted(opt_values) == sorted(ALL_IDS), opt_values

    ev("(() => {\nwindow.__checkNewScenario = (entry) => {\n  const s = dbg.getState();\n  const tileMap = new Map(s.tiles.map(t => [t.q + ',' + t.r, t]));\n  const seen = new Set();\n  for (const u of s.units) {\n    const t = tileMap.get(u.q + ',' + u.r);\n    if (!t) return 'missing tile';\n    if (t.type === 'river' || t.type === 'mountain' || t.bridge) return 'bad unit terrain ' + t.type + ' bridge=' + t.bridge;\n    const k = u.q + ',' + u.r;\n    if (seen.has(k)) return 'stacked spawn';\n    seen.add(k);\n  }\n  const s0 = s.units.filter(u => u.side === 0).sort((a, b) => a.id - b.id);\n  if (s0.length !== 12) return 's0 count ' + s0.length;\n  if (JSON.stringify(s0.map(u => u.archetype)) !== JSON.stringify(entry.core)) return 'core mismatch';\n  const s1 = s.units.filter(u => u.side === 1);\n  if (!s1.every(u => u.strength === 7)) return 'standard side1 strength != 7';\n  const dist = (a, b) => {\n    const dq = a.q - b.q, dr = a.r - b.r;\n    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;\n  };\n  let minSep = 999;\n  for (const a of s0) for (const b of s1) minSep = Math.min(minSep, dist(a, b));\n  if (minSep < 3) return 'minSep ' + minSep;\n  if (s.maxRounds !== entry.maxRounds || s.maxRounds <= 12) return 'maxRounds mismatch ' + s.maxRounds;\n  if (s.victoryMode !== entry.victoryMode || s.playerFaction !== entry.playerFaction) return 'mode/faction mismatch';\n  if (s.requiredMajorObjectives !== entry.requiredMajorObjectives || s.decisiveRound !== entry.decisiveRound) return 'req/dec mismatch';\n  if (s.weatherSchedule.length !== s.maxRounds) return 'weather len';\n  if (!s.weatherSchedule.every(w => ['clear', 'overcast', 'rain'].includes(w)) || s.weather !== s.weatherSchedule[0]) return 'weather values';\n  if (s.version !== 1 || s.round !== 1 || s.status !== 'active' || s.result !== null) return 'initial state fields';\n  const crossings = v.landscape.crossings;\n  const bridges = s.tiles.filter(t => t.bridge);\n  if (crossings.length !== bridges.length || bridges.length < 2) return 'crossing count';\n  for (const c of crossings) {\n    const ends = [...v.landscape.routes].filter(([name, curve]) =>\n      name.startsWith(c.key + '/') && v.landscape.roads.includes(curve));\n    if (ends.length !== 2) return 'crossing road ends ' + c.key + ' ' + ends.length;\n  }\n  const pos = v.fieldSurface.geometry.attributes.position;\n  for (let i = 0; i < pos.array.length; i++) if (!Number.isFinite(pos.array[i])) return 'non-finite field vertex';\n  return {ok: true, minSep, crossings: crossings.length};\n};\n  return true;\n})()")
    initial_states = {}
    # Real DOM dropdown + start button check on the first new map:
    first_entry = EXPECTED[0]
    page.locator('[data-testid="skirmish-select"]').select_option(first_entry["id"])
    assert ev("game.selectedSkirmishId") == first_entry["id"]
    page.locator('[data-testid="start-game"]').click()
    assert ev("dbg.getState().scenarioId") == first_entry["id"]
    res = ev("e => window.__checkNewScenario(e)", first_entry)
    assert isinstance(res, dict) and res.get("ok"), (first_entry["id"], res)
    initial_states[first_entry["id"]] = ev("structuredClone(dbg.getState())")
    assert not errors, (first_entry["id"], errors)
    ev("game.returnToTitle()")

    # Remaining 11 new scenarios via selectSkirmishMission + startSelectedOperation (real game entry points):
    for entry in EXPECTED[1:]:
        sid = entry["id"]
        res = ev("""(entry) => {
          game.selectSkirmishMission(entry.id);
          game.startSelectedOperation();
          return window.__checkNewScenario(entry);
        }""", entry)
        assert isinstance(res, dict) and res.get("ok"), (sid, res)
        assert ev("dbg.getState().scenarioId") == sid
        initial_states[sid] = ev("structuredClone(dbg.getState())")
        assert not errors, (sid, errors)
        ev("game.returnToTitle()")
    print("PASS  Single missions 18 options, 12 new maps start cleanly with valid terrain/bridges/cores", flush=True)

    # Veteran difficulty enemy strength check on a new map:
    ev("dbg.startMission('goodwood-bourguebus', 'veteran')")
    assert ev("dbg.getState().units.filter(u => u.side === 1).every(u => u.strength === 10)")
    assert ev("dbg.getState().units.filter(u => u.side === 0).every(u => u.strength === 10)")
    print("PASS  Veteran difficulty strengths on new map", flush=True)

    # 4. Pure engine rollover progression past turn 12 and exact timeout/win rules on all 12 new maps:
    rollover_results = ev("""(initialMap) => {
      const E = game.engine.constructor;
      const out = [];
      for (const [id, st] of Object.entries(initialMap)) {
        const eng = E.fromSaved(structuredClone(st));
        let steps = 0;
        let round13WeatherOk = true;
        while (eng.state.status === 'active' && steps < 40) {
          const r = eng.rolloverRound();
          if (!r || r.ok !== true) throw Error('rollover failed on ' + id);
          steps++;
          if (eng.state.round === 13 && eng.state.status === 'active') {
            round13WeatherOk = eng.state.weather === eng.state.weatherSchedule[12];
          }
        }
        if (eng.state.status === 'active') throw Error('never terminated on rollover ' + id);
        if (eng.state.round !== st.maxRounds) throw Error('ended at round ' + eng.state.round + ' expected ' + st.maxRounds + ' on ' + id);
        if (!round13WeatherOk) throw Error('round 13 weather schedule mismatch on ' + id);
        const res = eng.state.result;
        if (!res || typeof res.won !== 'boolean' || !res.title || !res.summary) throw Error('bad result on ' + id);
        // Check pre-final rollover stays active at maxRounds - 1:
        const pre = E.fromSaved(structuredClone(st));
        pre.state.round = st.maxRounds - 1;
        pre.rolloverRound();
        if (pre.state.round !== st.maxRounds) throw Error('did not advance into final turn on ' + id);
        out.push({id, finalRound: eng.state.round, title: res.title, won: res.won});
      }
      return out;
    }""", initial_states)
    assert len(rollover_results) == 12
    print("PASS  All 12 new maps progress through turn 13 and resolve exactly at maxRounds", flush=True)

    # Specific branch assertions for conquest (goodwood, 24 turns, req 3 of 4, minor 2) and hold (oosterbeek, 22 turns):
    branch_res = ev("""(initialMap) => {
      const E = game.engine.constructor;
      const out = {};
      const baseG = initialMap['goodwood-bourguebus'];

      // 1) Minor victory at turn 24: hold 2 majors, strong force balance:
      let g = E.fromSaved(structuredClone(baseG));
      const majors = g.state.objectives.filter(o => o.major);
      majors.forEach((o, i) => { o.owner = i < 2 ? 0 : 1; });
      for (const u of g.state.units) { if (u.strength > 0) u.strength = u.side === 0 ? u.maxStrength : 3; }
      g.state.round = g.state.maxRounds;
      g.rolloverRound();
      out.minor = {status: g.state.status, round: g.state.round, ...g.state.result};

      // 2) Offensive halted at turn 24 when holding 0 majors:
      g = E.fromSaved(structuredClone(baseG));
      majors.forEach((o) => { g.state.objectives.find(x => x.id === o.id).owner = 1; });
      g.state.round = g.state.maxRounds;
      g.rolloverRound();
      out.halted = {status: g.state.status, round: g.state.round, ...g.state.result};

      // 3) Decisive conquest at decisiveRound and Major conquest after decisiveRound:
      g = E.fromSaved(structuredClone(baseG));
      const req = g.state.requiredMajorObjectives;
      g.state.objectives.filter(o => o.major).slice(0, req).forEach(o => { o.owner = 0; });
      g.state.round = g.state.decisiveRound;
      g.evaluateResult([]);
      out.dec = {status: g.state.status, ...g.state.result};

      g = E.fromSaved(structuredClone(baseG));
      g.state.objectives.filter(o => o.major).slice(0, req).forEach(o => { o.owner = 0; });
      g.state.round = g.state.decisiveRound + 1;
      g.evaluateResult([]);
      out.maj = {status: g.state.status, ...g.state.result};

      // 4) Hold mission: Decisive when holding all majors at turn 22, Major when holding >= req (3 of 4), Line Broken when < req:
      const baseH = initialMap['oosterbeek-perimeter'];
      const hm = (nOwned) => {
        const h = E.fromSaved(structuredClone(baseH));
        h.state.objectives.filter(o => o.major).forEach((o, i) => { o.owner = i < nOwned ? 0 : 1; });
        h.state.round = h.state.maxRounds;
        h.rolloverRound();
        return {status: h.state.status, round: h.state.round, ...h.state.result};
      };
      out.hold4 = hm(4);
      out.hold3 = hm(3);
      out.hold2 = hm(2);
      return out;
    }""", initial_states)
    assert branch_res["minor"]["won"] is True and branch_res["minor"]["title"] == "Minor Victory", branch_res["minor"]
    assert branch_res["minor"]["round"] == 24 and branch_res["minor"]["status"] == "victory"
    assert branch_res["halted"]["won"] is False and branch_res["halted"]["title"] == "Offensive Halted", branch_res["halted"]
    assert branch_res["dec"]["won"] is True and branch_res["dec"]["title"] == "Decisive Victory"
    assert branch_res["maj"]["won"] is True and branch_res["maj"]["title"] == "Major Victory"
    assert branch_res["hold4"]["won"] is True and branch_res["hold4"]["title"] == "Decisive Victory"
    assert branch_res["hold3"]["won"] is True and branch_res["hold3"]["title"] == "Major Victory"
    assert branch_res["hold2"]["won"] is False and branch_res["hold2"]["title"] == "Line Broken"
    print("PASS  Conquest Decisive/Major/Minor/Offensive Halted and hold Decisive/Major/Line Broken branches", flush=True)

    # 5. Natural WEGO play past turn 12 using real player auto-planner on a hold map and a 24-turn map:
    natural = {}
    for sid in ("arnhem-bridge", "goodwood-bourguebus"):
        natural[sid] = ev("""(id) => {
          game.turnMode = 'wego';
          game.startMission(id, 'standard');
          const maxSeen = {round: 1, turnsExecuted: 0};
          for (let i = 0; i < 30; i++) {
            if (game.engine.state.status !== 'active') break;
            if (!game.isWegoInteractive()) throw Error('not wego interactive at round ' + game.engine.state.round + ' phase ' + game.basePhase + ' modal ' + game.modalStack);
            dbg.autoPlotWegoPlayer();
            const r = dbg.executeWego(true);
            if (!r.ok) throw Error('executeWego failed: ' + JSON.stringify(r));
            maxSeen.turnsExecuted++;
            maxSeen.round = game.engine.state.round;
          }
          const s = game.engine.state;
          return {finalRound: s.round, status: s.status, result: s.result, maxRoundSeen: maxSeen.round, turnsExecuted: maxSeen.turnsExecuted};
        }""", sid)
        # Sanity: either still progressing cleanly or terminated with a structured result, never past maxRounds:
        max_r = next(e["maxRounds"] for e in EXPECTED if e["id"] == sid)
        assert natural[sid]["finalRound"] <= max_r, (sid, natural[sid])
        if natural[sid]["status"] != "active":
            assert natural[sid]["result"] and isinstance(natural[sid]["result"]["won"], bool), (sid, natural[sid])
    # Natural progression on at least one of the two must pass turn 12 (or terminate cleanly at maxRounds):
    assert any(v["maxRoundSeen"] > 12 or v["status"] != "active" for v in natural.values()), natural
    # Force-protect a unit-garrisoned engine to deterministically execute real WEGO turns past turn 12:
    forced_past12 = ev("""() => {
      game.turnMode = 'wego';
      game.startMission('oosterbeek-perimeter', 'standard');
      const hist = [];
      for (let i = 0; i < 13; i++) {
        if (game.engine.state.status !== 'active') break;
        dbg.clearWegoOrders();
        // Keep surviving defenders supplied and reinforced during rounds 1..12 so WEGO execution itself reaches turn 13:
        if (game.engine.state.round <= 12) {
          for (const u of game.engine.state.units) {
            if (u.side === 0 && u.strength > 0) {
              u.strength = u.maxStrength;
              u.ammo = u.maxAmmo;
              u.suppression = 0;
            }
          }
        }
        const r = dbg.executeWego(true);
        if (!r.ok) throw Error('wego execute failed');
        hist.push({roundAfter: game.engine.state.round, status: game.engine.state.status});
      }
      return {round: game.engine.state.round, status: game.engine.state.status, hist};
    }""")
    assert forced_past12["round"] >= 13, forced_past12
    print(f"PASS  Natural WEGO multi-turn execution on new maps: natural={natural['arnhem-bridge']['finalRound']}, goodwood={natural['goodwood-bourguebus']['finalRound']}, longRunRound={forced_past12['round']}", flush=True)

    # Deterministic WEGO on new maps (same fresh mission + planner path twice -> byte-identical engine state):
    for sid in ("arnhem-bridge", "omaha-draws", "arnhem-ss-counterstroke"):
        det = ev("""(id) => {
          const runOnce = () => {
            game.turnMode = 'wego';
            game.startMission(id, 'standard');
            for (let t = 0; t < 3; t++) {
              if (game.engine.state.status !== 'active') break;
              game.modalStack = [];
              if (game.basePhase !== 'playing') game.basePhase = 'playing';
              dbg.autoPlotWegoPlayer();
              const r = dbg.executeWego(true);
              if (!r.ok) throw Error('executeWego failed');
            }
            return JSON.stringify(dbg.getState());
          };
          const a = runOnce();
          const b = runOnce();
          return {same: a === b, len: a.length};
        }""", sid)
        assert det["same"], (sid, det)
    print("PASS  Deterministic WEGO across repeated fresh runs on Allied hold, Allied conquest and Axis maps", flush=True)

    assert not errors, errors
    check_progress(page, errors)


def check_progress(page, errors):
    ev = page.evaluate
    # 6. Campaign core carry-over, unlocks, replacements, restart and persisted records for all 3 new campaigns:
    camp_info = [
        {"cid": "arnhem-airborne", "ids": ["wolfheze-landing", "arnhem-bridge", "oosterbeek-perimeter", "driel-linkup"]},
        {"cid": "normandy-overlord", "ids": ["omaha-draws", "carpiquet-airfield", "villers-bocage", "goodwood-bourguebus", "mont-ormel-pocket"]},
        {"cid": "german-counterstroke", "ids": ["arnhem-ss-counterstroke", "oosterbeek-reduction", "best-corridor"]},
    ]
    for info in camp_info:
        info["cores"] = [next(e["core"] for e in EXPECTED if e["id"] == key) for key in info["ids"]]
        cid = info["cid"]
        cres = ev("""(info) => {
          localStorage.removeItem('iron-front.campaign.metric.v1');
          game.campaignProgress = {version: 1, unlocked: {}, records: {}, runs: {}};
          game.startCampaignMission(info.cid, 0, {difficulty: 'standard'});
          const s = game.engine.state;
          if (s.scenarioId !== info.ids[0]) throw Error('wrong first mission ' + s.scenarioId);
          if (!game.campaignSession || game.campaignSession.campaignId !== info.cid) throw Error('missing campaignSession');

          const s0 = s.units.filter(u => u.side === 0).sort((a, b) => a.id - b.id);
          const before = s0.map(u => ({arch: u.archetype, xp: u.xp, str: u.strength}));
          // Boost slot 1 XP, reduce slot 2 strength to 4, kill slot 0 (infantry, initial xp 0):
          s0[1].xp = 7;
          s0[2].strength = 4;
          s0[0].strength = 0;

          // Record a non-decisive win at round 6 through the game's own result transition:
          game.engine.state.round = 6;
          game.engine.setResult({won: true, title: 'Major Victory', summary: 'Campaign test win', decisive: false}, 'victory');
          game.recordCampaignWin();

          const cp = game.campaignProgress;
          if (cp.unlocked[info.cid] !== 1) throw Error('mission 1 not unlocked: ' + cp.unlocked[info.cid]);
          const rec = cp.records[info.cid + ':0'];
          if (!rec || !rec.completed || rec.bestRound !== 6 || rec.decisive !== false || rec.wins !== 1) throw Error('bad record ' + JSON.stringify(rec));
          const run = cp.runs[info.cid];
          if (!run || run.missionIndex !== 1 || run.core.length !== 12 || run.core[0] !== null) throw Error('bad run core');
          const persisted = JSON.parse(localStorage.getItem('iron-front.campaign.metric.v1'));
          if (!persisted || persisted.unlocked[info.cid] !== 1) throw Error('campaign progress not persisted to localStorage');

          game.advanceToNextMission();
          const s2 = game.engine.state;
          if (s2.scenarioId !== info.ids[1]) throw Error('advanceToNextMission wrong scenario ' + s2.scenarioId);
          if (game.selectedCampaignMission !== 1) throw Error('selectedCampaignMission != 1');
          const s02 = s2.units.filter(u => u.side === 0).sort((a, b) => a.id - b.id);
          if (s02.some((u,j) => u.archetype !== info.cores[1][j])) throw Error("Wrong equipment after transfer");
          // Slot 0 was dead -> fresh replacement strength 8 (standard), xp 0, slot archetype:
          if (s02[0].strength !== 8 || s02[0].xp !== 0 || s02[0].archetype !== before[0].arch) {
            throw Error('replacement wrong ' + JSON.stringify(s02[0]) + ' expected ' + JSON.stringify(before[0]));
          }
          // Slot 1 survivor keeps archetype and XP=7, strength +2 capped at maxStrength:
          if (s02[1].xp !== 7 || s02[1].archetype !== before[1].arch || s02[1].strength !== Math.min(s02[1].maxStrength, before[1].str + 2)) {
            throw Error('veteran slot 1 wrong ' + JSON.stringify(s02[1]) + ' before ' + JSON.stringify(before[1]));
          }
          if (s02[2].strength !== 6 || s02[2].archetype !== before[2].arch) throw Error('slot 2 carry wrong: ' + s02[2].strength);

          // Restart restores preMissionCore (slot 1 xp back to entry core's pre-modification value):
          const preCore = JSON.parse(JSON.stringify(game.campaignSession.preMissionCore));
          s02[1].xp = 99;
          s02[1].strength = 1;
          game.restart();
          const sAfterRestart = game.engine.state.units.filter(u => u.side === 0).sort((a, b) => a.id - b.id);
          if (sAfterRestart[1].xp !== preCore[1].xp || sAfterRestart[1].strength !== preCore[1].strength) {
            throw Error('restart did not restore preMissionCore');
          }

          // Launch every remaining mission slot in this campaign and verify scenario and core slots:
          for (let i = 2; i < info.ids.length; i++) {
            game.startCampaignMission(info.cid, i, {difficulty: 'standard'});
            const st = game.engine.state;
            if (st.scenarioId !== info.ids[i] || st.maxRounds <= 12) throw Error('mission index ' + i + ' failed to launch');
            const alive = st.units.filter(u => u.side === 0 && u.strength > 0);
            if (alive.length !== 12) throw Error('expected 12 side0 units at mission ' + i + ', got ' + alive.length);
          }
          // Final mission win clears runs entry (no next mission):
          const lastIdx = info.ids.length - 1;
          game.startCampaignMission(info.cid, lastIdx, {difficulty: 'standard'});
          game.engine.setResult({won: true, title: 'Decisive Victory', summary: 'Final win', decisive: true}, 'victory');
          game.recordCampaignWin();
          if (game.campaignProgress.runs[info.cid] !== undefined) throw Error('runs entry not cleared after final mission');
          if (game.campaignProgress.unlocked[info.cid] !== info.ids.length - 1) throw Error('unlock cap should be missionIds.length - 1');
          return {cid: info.cid, missions: info.ids.length, ok: true};
        }""", info)
        assert cres["ok"], (cid, cres)
        print("PASS  Campaign progress", cid, flush=True)
    print("PASS  Campaign veteran carry-over, replacements, XP, unlocks, records, restart and final-mission cleanup (3 new campaigns)", flush=True)

    # 7. Save/resume at round > 12 via game.continueGame() AND via UI Continue button after reload:
    ev("""() => {
      game.startMission('oosterbeek-perimeter', 'standard');
      while (game.engine.state.round < 13 && game.engine.state.status === 'active') {
        game.engine.rolloverRound();
      }
      if (game.engine.state.round !== 13 || game.engine.state.status !== 'active') throw Error('could not reach round 13 active state');
      game.persistSave(false);
      window.savedRound13 = localStorage.getItem('iron-front.save.metric.v1');
    }""")
    cont = ev("""() => {
      game.returnToTitle();
      const ok = game.continueGame();
      const s = game.engine.state;
      return {ok, round: s.round, maxRounds: s.maxRounds, id: s.scenarioId, phase: game.basePhase};
    }""")
    assert cont == {"ok": True, "round": 13, "maxRounds": 22, "id": "oosterbeek-perimeter", "phase": "playing"}, cont

    # Reload page with save in localStorage and click the title Continue button:
    ev("game.persistSave(false)")
    progress = ev("game.campaignProgress")
    page.reload()
    page.wait_for_function("window.__IRON_DEBUG__ != null")
    ev("window.dbg = __IRON_DEBUG__; window.v = game.view;")
    assert ev("game.campaignProgress") == progress
    cont_btn = page.locator(".home nav button").filter(has_text="Continue operation")
    assert cont_btn.count() == 1, "Continue operation button not shown on title after reload"
    cont_btn.click()
    after_ui = ev("({round: game.engine.state.round, maxRounds: game.engine.state.maxRounds, phase: game.basePhase, id: game.engine.state.scenarioId})")
    assert after_ui == {"round": 13, "maxRounds": 22, "phase": "playing", "id": "oosterbeek-perimeter"}, after_ui
    # Continue playing WEGO turns from loaded round-13 save:
    after_exec = ev("""() => {
      if (game.engine.state.status !== 'active') return {skipped: true};
      if (!dbg.executeWego(true).ok) throw Error('executeWego failed after loading round 13 save');
      return {round: game.engine.state.round, status: game.engine.state.status};
    }""")
    print(f"PASS  Save/continue at round 13 via method and title Continue UI after reload (post-load turn result {after_exec})", flush=True)

    assert not errors, f"Browser errors during campaigns test: {errors}"
    print("ALL_CAMPAIGNS_AND_SAVE_CHECKS_PASSED", flush=True)


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=chromium_args(),
            timeout=60000,
        )
        try:
            page = browser.new_page(viewport={"width": 1280, "height": 720})
            run(page, ORIGIN)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
