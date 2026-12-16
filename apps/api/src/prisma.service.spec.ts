import { PrismaService } from './prisma.service';

describe('PostgreSQL connectivity (integration)', () => {
  const enabled = Boolean(process.env.DATABASE_URL && process.env.RUN_DB_INTEGRATION === '1');
  const testConnection = enabled ? it : it.skip;
  testConnection('connects and can execute a lightweight query', async () => {
    const prisma = new PrismaService();
    try {
      await prisma.$connect();
      const result = await prisma.$queryRaw<Array<{ value: number }>>`SELECT 1 AS value`;
      expect(Number(result[0]?.value)).toBe(1);
    } finally {
      await prisma.$disconnect();
    }
  });
});
