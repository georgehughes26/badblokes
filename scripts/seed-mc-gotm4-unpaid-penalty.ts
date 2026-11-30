// One-off: MC didn't pay his GOTM 4 (GW13-16) stake, so he gets a -1
// points penalty, plus the standing "a -1 comes with a £10 fine" rule
// (see seed-minus-one-fines.ts) — a flat £10 fine, exempt from the
// late-doubling machinery.
//
// His own GW13 "no pick" £5 fine is untouched here — that's the normal
// automatic NO_PICK fine already applied by the results engine, and it'll
// double on its own if still unpaid once GOTM 4's fines deadline passes,
// same as any other late fine (see lib/batch-settlement.ts buildLedger).
// This script only adds the separate -1-linked £10.
//
// Filed on GW11 — an empty week in the last COMPLETED batch (3, GW9-12),
// same convention as the other -1-linked fines: batch 4 only has GW13 so
// far, so there's nowhere else to put a standalone entry without merging
// it into his real GW13 fine (which would also wrongly expose this flat
// fine to GW13's own late-doubling, since exemptFromLateDoubling is a
// whole-row flag, not a partial one).
//
// Safe to re-run.
//   npx tsx scripts/seed-mc-gotm4-unpaid-penalty.ts
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { logAudit } from "../src/lib/audit";

const prisma = new PrismaClient();
const ADJUSTMENT_REASON = "GOTM 4 — stake not paid";
const FINE_AMOUNT = 10;
const FINE_REASON = `£10 — -1 penalty (${ADJUSTMENT_REASON})`;

async function main() {
  const admin = await prisma.user.findFirst({ where: { username: "george", role: "ADMIN" } });
  if (!admin) throw new Error("admin 'george' not found");

  const season = await prisma.season.findFirst({ where: { active: true } });
  if (!season) throw new Error("no active season");

  const mc = await prisma.user.findUnique({ where: { username: "mattycarroll" } });
  if (!mc) throw new Error("MC (mattycarroll) not found");

  const existingAdj = await prisma.pointsAdjustment.findFirst({
    where: { seasonId: season.id, userId: mc.id, reason: ADJUSTMENT_REASON },
  });
  if (existingAdj) {
    console.log("Adjustment already exists:", mc.name, existingAdj.points, existingAdj.reason);
  } else {
    const created = await prisma.pointsAdjustment.create({
      data: { seasonId: season.id, userId: mc.id, points: -1, reason: ADJUSTMENT_REASON },
    });
    await logAudit({
      actorId: admin.id,
      action: "CREATE",
      entityType: "PointsAdjustment",
      entityId: created.id,
      after: created,
      reason: ADJUSTMENT_REASON,
    });
    console.log("Created adjustment:", mc.name, created.points, created.reason);
  }

  const gw11 = await prisma.gameweek.findFirst({ where: { seasonId: season.id, weekNumber: 11 } });
  if (!gw11) throw new Error("GW11 not found");

  const existingFine = await prisma.fineLedgerEntry.findUnique({
    where: { gameweekId_userId: { gameweekId: gw11.id, userId: mc.id } },
  });
  if (existingFine) {
    console.log(`Skipping fine — MC already has a GW11 fine entry (£${existingFine.amount}, ${existingFine.reason})`);
    return;
  }

  const fine = await prisma.fineLedgerEntry.create({
    data: {
      gameweekId: gw11.id,
      userId: mc.id,
      amount: FINE_AMOUNT,
      reason: FINE_REASON,
      exemptFromLateDoubling: true,
      paid: false,
      recordedById: admin.id,
    },
  });
  await logAudit({
    actorId: admin.id,
    action: "CREATE",
    entityType: "FineLedgerEntry",
    entityId: fine.id,
    after: fine,
    reason: FINE_REASON,
  });
  console.log("Created fine:", mc.name, "GW11 £" + fine.amount, "-", fine.reason, "(paid:", fine.paid + ")");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
