import { prisma } from "../src/lib/prisma.js";

async function columnExists(name: string) {
  const rows = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT COUNT(*) AS n
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'profilechange'
      AND COLUMN_NAME = ${name}
  `;
  return Number(rows[0]?.n ?? 0) > 0;
}

async function main() {
  if (await columnExists("passwordHash")) console.log("SKIP passwordHash");
  else {
    await prisma.$executeRawUnsafe("ALTER TABLE `profilechange` ADD COLUMN `passwordHash` VARCHAR(255) NULL");
    console.log("OK  passwordHash");
  }
  if (await columnExists("loginPassword")) console.log("SKIP loginPassword");
  else {
    await prisma.$executeRawUnsafe("ALTER TABLE `profilechange` ADD COLUMN `loginPassword` VARCHAR(200) NULL");
    console.log("OK  loginPassword");
  }
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exit(1);
});
