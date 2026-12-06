// What the board shows when several asks meet: a past Version on the board takes it whole.

/** Compare shows only when asked, with a proposal to compare, and no past Version on show
 * (Versions' board stands in the file's place; Compare's over it would be blank). */
export function showsCompare(asked: boolean, hasProposal: boolean, onVersion: boolean): boolean {
  return asked && hasProposal && !onVersion;
}
