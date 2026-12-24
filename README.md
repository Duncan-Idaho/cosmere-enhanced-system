# Cosmere Enhanced System

A Foundry VTT module for the [Cosmere RPG](https://github.com/the-metalworks/cosmere-rpg) system: one shared place for
the rules that other modules automate. It knows what each condition changes, how it starts and when it ends.

> [!WARNING]
> **AI notice:** this module is written by an AI (Claude), under human direction.

**Status:** in development, nothing to install yet.

## What it will do

- **Conditions:** apply one with its value, its source and its end; remove it when that end comes; tell other modules.
- **Situations:** start and end of a turn, rests, health at 0, injuries and stances, and what they do to conditions.
- **Actions and talents:** a catalogue of what they do, which other modules can extend.
- **Your level of automation:** each rule is manual or automatic. With everything off, the game does not change.

Settings → Cosmere Enhanced System → Automation (GM only): a general choice sets every rule, then each one can be
changed. Everything starts manual. On first launch, the settings of the modules that used to apply these rules are taken
over once; only modules enabled in the world count.

It has no window and no button besides its settings: chat cards, combat tracker and HUD belong to other modules, such as
Cosmere Advanced Cards, the Cosmere Advanced Encounters fork and Cosmere Encounter HUD.

## About this module

A personal module, shared publicly in case it helps someone else. It is written with AI assistance and developed
separately: it is not affiliated with The Metalworks or with any community module, and it does not aim to replace any of
them. No contributions or requests are sent to those projects.

## Requirements

Foundry VTT 13 or 14 and the `cosmere-rpg` system 3.0.0 or later. No rules module is needed.

## Development

```
npm ci
npm run build      # the module, in dist/
npm run typecheck
npm run lint
npm test
npm run test:e2e   # in Foundry, on the author's machine only
```
