/**
 * Split a reverse-geocoded place label ("Springfield, Illinois, United States")
 * into stacked lines so a board header reads like the address block on a letter.
 * No trailing commas — the line break already does the comma's job.
 */
export function letterAddressLines(label: string): string[] {
  const parts = label
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts : [label.trim()];
}
