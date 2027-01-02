# Cosmere Enhanced System

A Foundry VTT module for the [Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg) system: one shared place for
the rules that other modules automate. It knows what each condition changes, how it starts and when it ends.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

It draws no chat cards of its own (except one to decide on infusions later, and one to tell the players what is lost while no GM is connected) and does not touch roll dialogs: cards, buttons, combat tracker and HUD belong to other
modules. On its own it applies rules (at the level you choose) and announces what happens.

- [Requirements and incompatibilities](#requirements)
- [Installation](#installation)
- [What it does](#what-it-does)
- [Automation levels](#automation-levels)
- [API](#api)

## Requirements

- Foundry VTT 13 or 14.
- The `cosmere-rpg` system 3.0.0 or later. Developed and tested on 3.2.1 (Foundry 13).
- No other module.

### Do not enable it together with

These modules used to apply the same rules themselves. Only the versions that **require** this module can be enabled next
to it; older versions would apply every rule twice.

| Module                                             | Do not enable with this module                                  |
| -------------------------------------------------- | --------------------------------------------------------------- |
| Cosmere Advanced Cards (`cosmere-advanced-cards`)  | 0.5.8 and earlier                                               |
| Cosmere Advanced Encounters (`cosmere-advanced-encounters`, fork or original) | 1.3.1.20 and earlier                 |
| Cosmere Encounter HUD (`cosmere-encounter-hud`)    | 0.8.1 and earlier                                               |

Cosmere Stormlight Spheres (`cosmere-stormlight-spheres`) can stay enabled, but it also ends Empowered on a rest: set
either its rest setting for Empowered to "never", or this module's `empowered.rest` rule to manual.

## Installation

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL, then enable the module in your world.

```
https://github.com/Duncan-Idaho/cosmere-enhanced-system/releases/latest/download/module.json
```

**Back up your world before the first launch.** If one of the modules above is enabled in the world, its settings are taken
over once and its data (value of a condition, its own actions) is converted to this module's format. That conversion
cannot be undone. If a step fails, the GM gets a permanent notification and it is retried at the next launch.

## What it does

- **Conditions:** the system's 22 conditions plus Braced, each with its effects on rolls, speed, actions and costs, its
  value (Afflicted, Enhanced, Diminished, Depleted), its source and its end. What a condition does is written in the
  changes of its effect, where you can read and edit it.
- **Durations:** a condition that has a duration is removed by itself at the right moment, whatever the order of
  play, fast and slow turns included, with or without Advanced Encounters. One carried by an item is never deleted, only
  suspended. Applying a condition by hand never asks for a duration: on Foundry 14, enter one in Foundry's own effect window
  if you want it to run out. On Foundry 13, durations in minutes or hours do not run out by themselves.
- **Maintained effects:** tapping a metalmind lasts as many rounds as the character's ranks. Using the action again before the
  end adds that many rounds. The effect ends on its bearer's turn: with the rule on auto, the window at the start of that turn
  first offers to maintain it. Storing the same attribute ends it early, and the other way round.
- **Situations:** start and end of turns, rests, health at 0, injuries, stances, end of scene.
- **Actions:** a compendium with *Stand Up*, *Regain Consciousness*, *Treat (Medicine)* and *Reinfuse* (only for a
  character with a surge or an action that infuses), added along with the system's
  "Basic Actions Pack"; the GM is offered once to add them to existing characters and adversaries (nothing is added without
  that). A catalogue of what other actions and talents do, which modules can extend.
- **Surge actions:** a character who has a surge gets, without asking, the actions that place its infusions: *Gravitation:
  Flight* and *Lash Opponent*, *Adhesion: Full Lashing*, *Tension: Rigid Clothing*, *Illumination: Disguising Another* and *Simple Illusion*. Characters
  already in play get them too, and lose them with the surge. One you delete does not come back. On the sheet they are
  filed under their surge, with the book's own actions (adversary sheets have no such sections). A character who gains a
  surge also gets *Reinfuse*; it leaves with the last one, unless you changed it. The world setting "Give surge
  actions" (**on by default**) turns this off and removes them. The book's own actions for healing, disguising yourself and
  hardening a defense place their infusion too, and the talents that change its cost, length or effect are applied. So do
  *Adhesion*, *Cohesion*, *Gravitation* and *Tension*, on an object or a place only, never a character: without a cards module,
  or a GM settling the request through the API, they play as before. The same
  setting off leaves those actions of the book as they are without the module (infusions already placed go on); what you wrote
  on an item, or another module added to the catalogue, still applies.
- When an action of a book carries its own switched bonus, the conditions of this module replace it instead
  of adding to it: one bonus, with its duration, and using the action again extends it. With the rule manual, this happens
  when the rule is applied; until then the action works as in the book's module. On Foundry 13, remove the condition by hand
  when it ends.
- *Treat (Medicine)* only makes the system's test: without a cards module, the GM judges it and restores the health by hand.
- **Infusions:** Investiture put into a character, an item or a place by a surge, with its points, its author and the
  infusions linked to it. An action that describes one places it when used; with the rule manual, placing it on someone
  else's character waits for their agreement or the GM's, and an action with a test always waits for the test to be judged.
  Refused, the Investiture comes back. At the start of the author's turn each infusion spends
  a point; with the rule on auto, a window first asks which infusions on themselves to continue and offers to extend one other,
  marking those about to end. *Decide later*, or closing it, spends nothing and posts a chat card that reopens the window; with no
  decision by the end of the turn, the infusions spend without being reinfused. Reinfusing uses the *Reinfuse* action (a single free action for all illusions), even when the
  sheet lacks it.
  An infusion shared by several characters shows its points on each of them; draining, reinfusing or reclaiming it from any of
  them changes it for all.
- **Zones (Foundry 14):** an infusion put into a place can be shown on the map. Using *Adhesion: Adhesive Trap*, *Abrasion:
  Reverse Abrasion*, *Tension: Surface Tension* (given to a character who has the surge and the talent) or the book's Abrasion
  action without a target lets you place a square zone with the mouse (Escape gives up). Whoever enters a trap, or stands in it
  when it appears, gets their own condition, allies included, never the author nor a token flying above; removing it frees
  only them, and ending the infusion frees everyone and removes the zone. Slippery ground only announces each entry, for the
  test to be judged. An adversary's zone is visible to the GM only. A button on the sheet marks on the map, with a one-square
  zone, an infusion placed on a door or a lock; distances for reinfusing and reclaiming are then measured to it. Deleting the
  zone ends the infusion. On Foundry 13 nothing changes: the place is only a text.
- **Simple Illusion:** using *Illumination: Simple Illusion* asks for a picture (a crate, a barrel, a chest, a boulder, a bush, a
  piece of wall, or any file for those allowed to browse files) and its size, within the author's ranks, then places it on the
  map with the mouse. Everyone sees an ordinary tile, part of the scenery, and nothing on it says it is an illusion; an
  adversary's use of the action is shown in chat to the GM only. It blocks neither sight nor movement. It costs 1 point per
  10 minutes (60 rounds of combat). Ending the infusion removes the tile, and deleting the tile ends the infusion. Only a GM's
  client can create it: without one, or after Escape, the infusion is placed anyway and its picture can be placed later from
  the sheet. Works on Foundry 13 and 14.
- **Created tokens:** using the book's *Illumination*, *Physical Illusion* or *Fine Control* asks for a name, a picture and a size
  within the author's ranks, filled in from the targeted token if there is one, then places a token on the map with the mouse.
  The author's players own it and move it; it carries the infusion, and the two go together: ending the infusion removes the
  token and the character made for it, deleting the token ends the infusion. With *Multiplicative Lightweaving*, several alike
  tokens are placed one click at a time and end with the first. A physical illusion or an animated object has the health and
  defenses its author's ranks give, set once; at 0 health its infusion ends (`infusion.broken`). Attacks are made from the author.
  Only the GM and the author's owners see the infusion's icon on the token: for anyone else nothing sets it apart, and an
  adversary's use of the action is shown in chat to the GM only. A copy of the token is removed. Escape, or no GM connected,
  gives the Investiture back. Works on Foundry 13 and 14; the setting "Give surge actions" turns it off.
- **End of scene:** a GM button in the token controls lifts Empowered (and every effect that lasts
  until then, such as a Determined given for the scene) from the selected tokens, or from the active scene and the players' characters. It does not ask for
  confirmation.

On the system's sheets, effect windows and token palette, it only adds what is needed to see and enter this data:

- clicking Afflicted, Enhanced, Diminished or Depleted asks for its value, and lets you add several or remove them;
- actions the character cannot take are greyed out, with the reason as a tooltip;
- a speed changed by a condition or an effect is marked like a modified attribute, and the speed window starts from the
  speed without them;
- the Effects tab lists the infusions the character made, with their points, and lets its owner reinfuse or reclaim them;
- the Effects tab also shows what is placed on the character itself, which the system leaves out: infusions, with their
  surge, points and author, and effects an action left there. "Temporary" holds what has a duration or Investiture. A player
  is not told the name of an NPC they cannot see;
- on the same tab, the GM has a "Create effect" button: it puts a plain effect on the character and opens its window;
- an effect window has an "Infusion" tab: surge, author, points and how fast they are spent. There the GM corrects the points and
  the pace (the author's Investiture does not change; at 0 the infusion ends), or makes an ordinary effect of a character or an
  item an infusion. Each line of the author's list opens it. Players can only read it. On Foundry 14, an infusion that also has a
  duration ends at whichever comes first;
- with the Stormlight Handbook enabled, a button next to the injury roll makes the Shardblade injury roll;
- the Effects tab of an item sheet shows what the module will do when the item is used, and where that comes from (the
  item, another module, the built-in list, its description). On an item they can edit, the GM sets what it requires and
  removes, and which of its effects are applied on use, on whom; "Replace for this item" copies a known rule onto the item
  to change it;
- the Changes tab of an effect window says what the effect changes (rolls, costs, speed, actions) and lets the GM add or
  remove such a change without writing JSON.

These additions are **on by default**, even with every rule manual: the world setting "Additions to the system sheet"
turns all of them off.

Independently of these settings, with the Stormlight Handbook enabled, removing the Erudition talent also removes the
skill ranks and the expertise it gave.

An action a condition forbids (an Unconscious character) is greyed out but can still be used. The world setting "Refuse
actions forbidden by a condition" (**off by default**) refuses it with a warning.

An action that reclaims infusions opens a window with the distance to each one. Reinfusing shows it too. The
world setting "Reinfuse and reclaim only within reach" (**on by default**) refuses those out of range: 5 feet, or
30 (the spren bond) for an illusion, further with the talents that say so; a longer weapon does not change that. An
unknown distance is never refused. The setting "Range to reclaim an illusion" chooses between the spren bond (default)
and reach.

A rule started by someone's gesture (an action, a movement, a rest, a change of health, an injury card) is applied by that
person's client, as they have rights on the characters it changes. The active GM's client applies everything else: turns and
rounds, and what a player has no right to change.

With no GM connected, players can still play the rules their own characters trigger: what an action does when used
(Brace, a stance…), the end of Braced on an attack or a movement, rests, falling to 0 health and coming back, and a
return to life. An action then only affects the targets that player owns; an infusion on anyone else is refused, and its
Investiture given back.

Whatever is lost for want of a GM is said in a chat card every player sees, one per cause: a refused gesture, an action
that left a target unchanged, an infusion whose points or effects are left without an origin, or a combat moving on while
rules set to auto, or timed conditions, wait. The card names the characters and says how to settle it by hand. With a GM
connected, or when the player has the rights needed, there is none.

What still needs a GM: everything that follows
turns and rounds, the end of combat, and the vision of a Disoriented character.

## Automation levels

**Settings → Cosmere Enhanced System → Automation** (GM only). A general choice sets every rule, then each one can be
changed.

- **Manual** (default): the module does nothing by itself. Modules such as Cosmere Advanced Cards can turn the pending rule
  into a button.
- **Auto:** the module applies the rule with no click.

| Rule                  | Auto does                                                               |
| --------------------- | ----------------------------------------------------------------------- |
| `speed.net`           | writes the speed left by conditions into the character's speed          |
| `surprised.turnEnd`   | ends Surprised at the end of the turn, unless it has its own duration                                   |
| `afflicted.turnEnd`   | applies Afflicted damage at the end of the turn                         |
| `empowered.refill`    | refills Investiture while Empowered                                     |
| `empowered.rest`      | ends Empowered on a rest                                                |
| `exhausted.longRest`  | removes a level of Exhausted on a long rest                             |
| `disoriented.vision`  | limits the vision of a Disoriented character                            |
| `health.zero`         | Unconscious and Prone at 0 health                                       |
| `health.recover`      | regains consciousness above 0 health                                    |
| `injury.state`        | completes an injury and applies the condition it rolls                  |
| `life.return`         | never by itself: offered when a revival is attempted                    |
| `action.use`          | applies what an action says when used (Stand Up, Brace, catalogue)      |
| `action.maintain`     | asks, on the turn an effect ends, whether to maintain it by using its action again           |
| `infusion.place`      | places the infusion an action describes, except after a test            |
| `infusion.upkeep`     | spends infusions at the start of their author's turn, after a window to continue or reinfuse |
| `infusion.heal`       | heals the bearer of a healing infusion at the start of their turn                            |
| `infusion.zone`       | Foundry 14: applies what an infusion's zone does to whoever enters it, except after a test   |
| `infusion.broken`     | ends the infusion of a created token that drops to 0 health                                  |
| `braced.end`          | ends Braced on movement, attack or end of combat                        |
| `stance.combatEnd`    | ends stances with the combat                                            |

Below some rules, a choice refines them: which boss turn Afflicted acts on, which rest ends Empowered, when an injury's
Surprised applies, stance taken by a talent's action, states read from an action's text.

Without a combat tracker module that tracks turns, a turn ends when the next one starts, when the round changes or when the
combat ends.

## API

`game.modules.get('cosmere-enhanced-system').api`, available from the `cosmere-enhanced-system.init` hook. Every type is in
[`src/api/types.ts`](src/api/types.ts), and the data format (flags, effect changes, announcements) in
[`docs/api.md`](docs/api.md) (in French).

The examples below are run in Foundry by the module's tests. Each can be pasted in a script macro, with one token selected.

### Read, apply and remove a condition

```js
const ces = game.modules.get('cosmere-enhanced-system').api;
const actor = canvas.tokens.controlled[0].actor;

const posed = await ces.states.apply(actor, 'afflicted', {
  value: { formula: '1d4', damageType: 'vital' },
  reason: { rule: 'my-module', label: 'Poisoned blade' },
});
if (!posed.ok) ui.notifications.warn(posed.refused); // 'immune', 'noGM'…

for (const instance of ces.states.get(actor, 'afflicted').instances) {
  console.log(instance.label, instance.value.formula, instance.duration);
}

const removed = await ces.states.remove(actor, 'afflicted');
if (removed.ok && removed.change.undo) await ces.states.restore(removed.change.undo);
await ces.states.remove(actor, 'afflicted'); // the condition is back: remove it again
```

### Ask what conditions change

```js
const ces = game.modules.get('cosmere-enhanced-system').api;
const actor = canvas.tokens.controlled[0].actor;

await ces.states.apply(actor, 'slowed');
const { speed, actions } = ces.data(actor); // also actor.flags['cosmere-enhanced-system']
console.log(speed.walk.value, speed.walk.modifiers.map((modifier) => modifier.label), actions.actionsLost);

const roll = ces.rolls.resolve({ actor, skill: 'ath', targets: [...game.user.targets].map((token) => token.document) });
console.log(roll.d20, roll.penalty, roll.modifiers.map((modifier) => `${modifier.label}: ${modifier.outcome}`));
await ces.states.remove(actor, 'slowed');
```

### React to what happens

```js
const ces = game.modules.get('cosmere-enhanced-system').api;

Hooks.on('cosmere-enhanced-system.stateChange', (change) => {
  if (change.user !== game.user.id) return; // only one client writes the card
  console.log(change.status, change.change, change.reason.rule);
});

// GM only: a rule in manual mode waits (`due`); in auto mode it has acted (`done`).
Hooks.on('cosmere-enhanced-system.rule', (event) => {
  console.log(event.phase, event.label);
  // to trigger a `due` rule later, even after a reload: await ces.rules.run(event.request);
});

// GM only: runs in the turn queue, after the module's own rules; the next step waits for it.
ces.turns.on('turnStart', 'my-module.refresh', async (turn) => {
  console.log(turn.actor, turn.speed);
});
```

### Describe your module's actions

```js
const ces = game.modules.get('cosmere-enhanced-system').api;

// In the `cosmere-enhanced-system.init` hook, on every client.
ces.catalog.register('my-module', {
  'my-poisoned-blade': {
    applies: [
      {
        status: 'slowed',
        target: 'targets',
        on: 'hit',
        duration: { value: 1, units: 'turns', expiry: 'turnEnd' },
        turnOf: 'origin',
      },
    ],
  },
});
```

The key is the `system.id` of the action. An effect can also contribute without any code: give it a change on
`flags.cosmere-enhanced-system.rolls`, `.grants`, `.costs`, `.speed` or `.actions`, mode "Add", with a JSON value such as
`{"kind":"advantage","skills":["ath"]}`.

### Positions, stance, end of scene

```js
const ces = game.modules.get('cosmere-enhanced-system').api;
const token = canvas.tokens.controlled[0].document;

console.log(ces.positions.enemiesWithin(token, 5), ces.stance(token.actor));
await ces.scene.end([token]); // GM only; without a target: the active scene and the players' characters
```

## About this module

A personal module, shared publicly in case it helps someone else. It is written with AI assistance and developed
separately: it is not affiliated with The Metalworks or with any community module, and it does not aim to replace any of
them. No contributions or requests are sent to those projects.

## Development

```
npm ci
npm run build      # the module, in dist/
npm run typecheck
npm run lint
npm test
npm run test:e2e   # in Foundry, on the author's machine only
```
