/** Up to two initials from a display name or email, e.g. "Ada King Lovelace" → "AL". */
export const getInitials = (nameOrEmail: string): string => {
  const words = nameOrEmail.trim().split(/\s+/).filter(Boolean);
  const edges = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return edges.map((word) => Array.from(word)[0].toUpperCase()).join("");
};
