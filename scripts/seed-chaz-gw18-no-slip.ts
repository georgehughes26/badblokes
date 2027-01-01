// One-off: Chaz didn't put his bet on again (GW18) — same treatment as
// GW17 (see seed-chaz-gw17-no-slip.ts): his "no bet slip" fine goes from
// £5 to £10, plus another -1 points penalty. The reason text is
// distinguished with the week number this time, since a second "Didn't
// put his bet on" adjustment is a new, separate penalty for a new
// incident, not the same one re-applied (an identical reason string would
// otherwise look idempotent-and-already-applied against the GW17 one).
//
// GW18 is already settled, so this corrects the existing Result +
// FineLedgerEntry rows directly, and stamps the override onto the Pick so
// a future re-settle of GW18 won't recompute it back to £5.
//
// Safe to re-run.
//   npx tsx scripts/seed-chaz-gw18-no-slip.ts
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { logAudit } from "../src/lib/audit";

const prisma = new PrismaClient();
const FINE_AMOUNT = 10;
const FINE_REASON = "£10 — no bet slip";
const ADJUSTMENT_REASON = "Didn't put his bet on (GW18)";

async function main() {
  const admin = await prisma.user.findFirst({ where: { username: "george", role: "ADMIN" } });
  if (!admin) throw new Error("admin 'george' not found");

  const season = await prisma.season.findFirst({ where: { active: true } });
  if (!season) throw new Error("no active season");

  const chaz = await prisma.user.findUnique({ where: { username: "Chaz" } });
  if (!chaz) throw new Error("Chaz not found");

  const gw18 = await prisma.gameweek.findFirst({ where: { seasonId: season.id, weekNumber: 18 } });
  if (!gw18) throw new Error("GW18 not found");

  const pick = await prisma.pick.findUnique({ where: { gameweekId_userId: { gameweekId: gw18.id, userId: chaz.id } } });
  if (!pick) throw new Error("Chaz has no GW18 pick");

  const before = {
    pick: { fineOverrideAmount: pick.fineOverrideAmount, fineOverrideReason: pick.fineOverrideReason },
  };

  await prisma.pick.update({
    where: { id: pick.id },
    data: { fineOverrideAmount: FINE_AMOUNT, fineOverrideReason: FINE_REASON },
  });

  const result = await prisma.result.update({
    where: { gameweekId_userId: { gameweekId: gw18.id, userId: chaz.id } },
    data: { fineAmount: FINE_AMOUNT, fineReason: FINE_REASON },
  });

  const fine = await prisma.fineLedgerEntry.update({
    where: { gameweekId_userId: { gameweekId: gw18.id, userId: chaz.id } },
    data: { amount: FINE_AMOUNT, reason: FINE_REASON },
  });

  await logAudit({
    actorId: admin.id,
    action: "UPDATE",
    entityType: "Result",
    entityId: result.id,
    before,
    after: { fineAmount: result.fineAmount, fineReason: result.fineReason, fineLedgerEntryId: fine.id, paid: fine.paid },
    reason: "GW18 no-bet-slip fine bumped from £5 to £10",
  });
  console.log("Updated GW18 fine for", chaz.name, "-> £" + fine.amount, "-", fine.reason, "(paid:", fine.paid + ")");

  const existingAdj = await prisma.pointsAdjustment.findFirst({
    where: { seasonId: season.id, userId: chaz.id, reason: ADJUSTMENT_REASON },
  });
  if (existingAdj) {
    console.log("Adjustment already exists:", chaz.name, existingAdj.points, existingAdj.reason);
  } else {
    const created = await prisma.pointsAdjustment.create({
      data: { seasonId: season.id, userId: chaz.id, points: -1, reason: ADJUSTMENT_REASON },
    });
    await logAudit({
      actorId: admin.id,
      action: "CREATE",
      entityType: "PointsAdjustment",
      entityId: created.id,
      after: created,
      reason: ADJUSTMENT_REASON,
    });
    console.log("Created adjustment:", chaz.name, created.points, created.reason);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
