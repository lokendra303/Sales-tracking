import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../src/lib/prisma.js";

function ignorable(message: string) {
  return /already exists|duplicate/i.test(message);
}

async function run(sql: string, label: string) {
  try {
    const count = await prisma.$executeRawUnsafe(sql);
    console.log(`OK  ${label}${typeof count === "number" ? ` (${count})` : ""}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (ignorable(message)) {
      console.log(`SKIP ${label}`);
      return;
    }
    throw error;
  }
}

async function main() {
  const sqlPath = path.resolve(__dirname, "sql/add-location-audit.sql");
  const create = readFileSync(sqlPath, "utf8")
    .split(";")
    .map((part) =>
      part
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
  for (const statement of create) {
    await run(statement, "locationaudit table");
  }

  const existing = await prisma.$queryRawUnsafe<Array<{ n: bigint | number }>>(
    "SELECT COUNT(*) AS n FROM locationaudit",
  );
  const count = Number(existing[0]?.n ?? 0);
  if (count > 0) {
    console.log(`SKIP backfill (${count} rows already stored)`);
    return;
  }

  await run(
    `INSERT INTO locationaudit (tenantId, userId, sessionId, event, note, lat, lng, accuracy, capturedAt, createdAt)
     SELECT tenantId, userId, sessionId, 'LOCATION', NULL, lat, lng, accuracy, capturedAt, receivedAt
     FROM locationlog`,
    "copy earlier GPS points",
  );
  await run(
    `INSERT INTO locationaudit (tenantId, userId, visitId, event, note, lat, lng, accuracy, capturedAt, createdAt)
     SELECT v.tenantId, v.userId, v.id, 'VISIT_START', COALESCE(l.name, c.name, 'Visit'),
            v.checkinLat, v.checkinLng, v.checkinAccuracy, v.checkedInAt, v.checkedInAt
     FROM visit v
     LEFT JOIN \`lead\` l ON l.id = v.leadId
     LEFT JOIN customer c ON c.id = v.customerId
     WHERE v.checkinLat IS NOT NULL AND v.checkinLng IS NOT NULL`,
    "copy visit check-ins",
  );
  await run(
    `INSERT INTO locationaudit (tenantId, userId, visitId, event, note, lat, lng, accuracy, capturedAt, createdAt)
     SELECT v.tenantId, v.userId, v.id, 'VISIT_COMPLETE',
            CONCAT(
              CASE v.outcome
                WHEN 'SUCCESS' THEN 'Completed visit'
                WHEN 'UNAVAILABLE' THEN 'Customer not there'
                WHEN 'LATER' THEN 'Do later'
                ELSE 'Completed visit'
              END,
              ' · ',
              COALESCE(l.name, c.name, 'Visit')
            ),
            v.checkoutLat, v.checkoutLng, v.checkoutAccuracy,
            COALESCE(v.checkedOutAt, v.updatedAt), COALESCE(v.checkedOutAt, v.updatedAt)
     FROM visit v
     LEFT JOIN \`lead\` l ON l.id = v.leadId
     LEFT JOIN customer c ON c.id = v.customerId
     WHERE v.checkoutLat IS NOT NULL AND v.checkoutLng IS NOT NULL`,
    "copy visit completions",
  );
  console.log("Location history table ready");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Could not add location history");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
