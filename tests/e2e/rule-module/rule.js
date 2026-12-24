/* global Hooks, CONFIG, cosmereRPG, foundry */
// Un type d'action et un type d'événement de règle d'objet venus d'un module (API du système).
const ID = 'ces-banc-regle';

Hooks.once('init', () => {
  globalThis.__cesRule = { ran: [] };
  cosmereRPG.api.registerItemEventHandlerType({
    source: ID,
    type: `${ID}-note`,
    label: 'Note (banc)',
    config: { schema: { text: new foundry.data.fields.StringField({ initial: '' }) } },
    executor: function (event) {
      globalThis.__cesRule.ran.push({ text: this.text, item: event.item?.name });
    },
  });
  cosmereRPG.api.registerItemEventType({
    source: ID,
    type: `${ID}-event`,
    label: 'Événement (banc)',
    hook: `${ID}.event`,
    transform: (item) => ({ document: item }),
  });
});

// Une condition du système complétée par un module, et un état ajouté à la palette du jeton : chacun porte un changement.
Hooks.once('init', () => {
  const key = 'flags.cosmere-enhanced-system.grants';
  CONFIG.statusEffects.find((status) => status.id === 'prone').changes = [
    { key, mode: 2, value: '[{"kind":"advantage","attack":"melee","reach":true}]' },
  ];
  CONFIG.statusEffects.push({
    id: 'braced',
    name: 'Braced (banc)',
    img: 'icons/svg/shield.svg',
    _id: 'condbraced'.padEnd(16, '0'),
    changes: [{ key, mode: 2, value: '[{"kind":"disadvantage","attack":true}]' }],
  });
});
