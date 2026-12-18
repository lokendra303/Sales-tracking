import { prisma } from "../src/lib/prisma.js";

async function main() {
  const rows = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT COUNT(*) AS n
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'emailotp'
      AND COLUMN_NAME = 'code'
  `;
  if (Number(rows[0]?.n ?? 0) > 0) {
    console.log("SKIP code");
  } else {
    await prisma.$executeRawUnsafe(
      "ALTER TABLE `emailotp` ADD COLUMN `code` VARCHAR(16) NULL AFTER `purpose`",
    );
    console.log("OK  code");
  }
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exit(1);
});
