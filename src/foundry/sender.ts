// Qui a envoyé une requête au MJ actif. Foundry le sait (le serveur met l'utilisateur dans l'événement `userQuery`) mais ne
// le passe pas à qui la traite : le socle l'écoute aussi. Un identifiant écrit dans la demande par le joueur ne prouverait
// rien.
const senders = new WeakMap<object, string>();

type Listener = (user: string, id: string, name: string, data: unknown) => void;

/** À l'`init` : avant toute requête. */
export function watchSenders(): void {
  const socket = game.socket as unknown as { on(event: string, listener: Listener): void } | null;
  socket?.on('userQuery', (user, _id, _name, data) => {
    if (data && typeof data === 'object') senders.set(data, user);
  });
}

/**
 * L'expéditeur de ces données de requête, ou `null` : inconnu, donc sans droits. Foundry traite la requête avant que notre
 * écoute ne reçoive l'événement, dans la même tâche : d'où l'attente.
 */
export async function senderOf(data: object): Promise<string | null> {
  await Promise.resolve();
  return senders.get(data) ?? null;
}
