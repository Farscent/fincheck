// Evidence check for numeric monetary shorthand. Dates may also produce candidates;
// this validates proposals, never commits or guesses an ambiguous amount.
export function monetaryCandidates(text: string) {
  const found: number[] = [];
  for (const match of text.matchAll(
    /(?:IDR\s*|Rp\s*)?(\d+(?:[.,]\d+)*)(?:\s*(miliar|milyar|billion|bn|juta|ribu|million|thousand|jt|rb|k)\b)?/gi,
  )) {
    const raw = match[1],
      unit = match[2]?.toLowerCase();
    if (!unit && !/IDR|Rp/i.test(match[0])) {
      const after = text.slice((match.index ?? 0) + match[0].length),
        before = text.slice(0, match.index ?? 0);
      if (
        /^\s*(?:January|February|March|April|May|June|July|August|September|October|November|December|Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember|days|hari)\b/i.test(
          after,
        ) ||
        /(?:January|February|March|April|May|June|July|August|September|October|November|December|Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember)\s*$/i.test(
          before,
        )
      )
        continue;
    }
    const grouped = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw);
    const value = Number(
      grouped ? raw.replace(/[.,]/g, "") : raw.replace(",", "."),
    );
    const multiplier =
      unit && ["miliar", "milyar", "billion", "bn"].includes(unit)
        ? 1e9
        : unit && ["juta", "million", "jt"].includes(unit)
          ? 1e6
          : unit
            ? 1e3
            : 1;
    const amount = value * multiplier;
    if (Number.isSafeInteger(amount) && amount > 0) found.push(amount);
  }
  return found;
}
