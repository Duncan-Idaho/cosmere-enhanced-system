import { migrate } from './migration';
import { registerMenu } from './settings/menu';
import { registerSettings } from './settings/settings';

Hooks.once('init', () => {
  registerSettings();
  registerMenu();
});

Hooks.once('ready', () => void migrate());
