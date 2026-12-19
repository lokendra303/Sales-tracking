import { prisma } from "../src/lib/prisma.js";

async function columnExists() {
  const rows = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT COUNT(*) AS n
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'user'
      AND COLUMN_NAME = 'photoPath'
  `;
  return Number(rows[0]?.n ?? 0) > 0;
}

async function tableExists() {
  const rows = await prisma.$queryRaw<Array<{ n: bigint | number }>>`
    SELECT COUNT(*) AS n
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'profilechange'
  `;
  return Number(rows[0]?.n ?? 0) > 0;
}

async function main() {
  if (await columnExists()) console.log("SKIP photoPath");
  else {
    await prisma.$executeRawUnsafe("ALTER TABLE `user` ADD COLUMN `photoPath` VARCHAR(255) NULL");
    console.log("OK  photoPath");
  }
  if (await tableExists()) console.log("SKIP profilechange");
  else {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE \`profilechange\` (
        \`id\` INTEGER NOT NULL AUTO_INCREMENT,
        \`tenantId\` INTEGER NOT NULL,
        \`userId\` INTEGER NOT NULL,
        \`name\` VARCHAR(191) NOT NULL,
        \`phone\` VARCHAR(191) NOT NULL,
        \`email\` VARCHAR(191) NULL,
        \`designation\` VARCHAR(80) NULL,
        \`city\` VARCHAR(80) NULL,
        \`address\` TEXT NULL,
        \`photoPath\` VARCHAR(255) NULL,
        \`status\` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
        \`reviewedById\` INTEGER NULL,
        \`reviewedAt\` DATETIME(3) NULL,
        \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        INDEX \`profilechange_tenant_status_idx\`(\`tenantId\`, \`status\`),
        INDEX \`profilechange_user_status_idx\`(\`userId\`, \`status\`),
        PRIMARY KEY (\`id\`),
        CONSTRAINT \`profilechange_user_fk\` FOREIGN KEY (\`userId\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE
      ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
    console.log("OK  profilechange");
  }
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await prisma.$disconnect();
  process.exit(1);
});
