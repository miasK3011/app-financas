type Listener = () => void;

const listeners = new Set<Listener>();

/** Avisa as telas abertas de que os dados mudaram por trás delas (sincronização). */
export function notifyDataChanged(): void {
  for (const listener of [...listeners]) listener();
}

/** Devolve a função que cancela a inscrição. */
export function onDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
