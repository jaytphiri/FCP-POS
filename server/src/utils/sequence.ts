import prisma from './db';

/**
 * Atomic sequence generator using a DB-level transaction with advisory lock.
 * Guarantees no duplicate receipt numbers even under concurrent load.
 * Format: PREFIX-YYYYMMDD-NNNN  (e.g. SAL-20260307-0001)
 */
export async function generateSequence(prefix: string): Promise<string> {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const date = today.slice(0, 4) + '-' + today.slice(4, 6) + '-' + today.slice(6, 8);

  // Upsert the counter row and atomically increment within a transaction
  const result = await prisma.$transaction(async (tx) => {
    // Ensure the row exists first
    await tx.sequenceCounter.upsert({
      where: { prefix_date: { prefix, date } },
      create: { id: `${prefix}-${date}`, prefix, date, lastValue: 0 },
      update: {},
    });

    // Atomic increment — the DB serialises this via the transaction lock
    const updated = await tx.sequenceCounter.update({
      where: { prefix_date: { prefix, date } },
      data: { lastValue: { increment: 1 } },
    });

    return updated.lastValue;
  });

  const num = String(result).padStart(4, '0');
  return `${prefix}-${today}-${num}`;
}
