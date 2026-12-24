/* global Hooks, cosmereRPG, foundry */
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
