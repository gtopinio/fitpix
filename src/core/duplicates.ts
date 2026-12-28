// D10 duplicate detection. Byte size is compared first; SHA-256 is only
// computed and compared when sizes match. Names never decide.

export type DuplicateCandidate = {
  id: string;
  name: string;
  sizeBytes: number;
  /** Cached SHA-256 hex digest, when already computed. */
  sha256?: string;
};

export type NewCandidate = {
  sizeBytes: number;
  /** Computes the SHA-256 hex digest lazily, at most once per check. */
  sha256: () => Promise<string>;
};

export type DuplicateMatch = {
  duplicateOfId: string;
  sha256: string;
};

/**
 * Finds an existing candidate with identical content. Returns null when no
 * existing entry matches; entries with a different byte size are skipped
 * without computing any hashes.
 */
export async function findDuplicate(
  candidate: NewCandidate,
  existing: readonly DuplicateCandidate[],
  ensureHash: (entry: DuplicateCandidate) => Promise<string>,
): Promise<DuplicateMatch | null> {
  let candidateHash: string | null = null;
  const sameSize = existing.filter((entry) => entry.sizeBytes === candidate.sizeBytes);

  for (const entry of sameSize) {
    if (candidateHash === null) {
      candidateHash = await candidate.sha256();
    }
    const existingHash = entry.sha256 ?? (await ensureHash(entry));
    if (existingHash.toLowerCase() === candidateHash.toLowerCase()) {
      return { duplicateOfId: entry.id, sha256: candidateHash };
    }
  }
  return null;
}
