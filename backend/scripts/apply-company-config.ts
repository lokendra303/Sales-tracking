import { prisma } from "../src/lib/prisma.js";

async function hasColumn(name: string) {
  const rows = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT COUNT(*) AS n
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'tenantsettings'
      AND COLUMN_NAME = ${name}
  `;
  return Number(rows[0]?.n ?? 0) > 0;
}

async function add(name: string, sql: string) {
  if (await hasColumn(name)) {
    console.log(`SKIP ${name}`);
    return;
  }
  await prisma.$executeRawUnsafe(sql);
  console.log(`OK  ${name}`);
}

async function main() {
  await add("visitStartRadiusMeters", "ALTER TABLE `tenantsettings` ADD COLUMN `visitStartRadiusMeters` INT NULL");
  await add(
    "visitFinishRadiusMeters",
    "ALTER TABLE `tenantsettings` ADD COLUMN `visitFinishRadiusMeters` INT NOT NULL DEFAULT 300",
  );
  await add("navLabels", "ALTER TABLE `tenantsettings` ADD COLUMN `navLabels` JSON NULL");
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exit(1);
});
