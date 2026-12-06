// A sheet (the kit's end-panel drawer on a phone) goes away as its own Escape takes it: a
// Close inside one sends that Escape from where it is, so none stays open behind.
export function putAway(from: HTMLElement | null): void {
  from?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}
