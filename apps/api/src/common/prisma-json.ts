import type { Prisma } from '@prisma/client';

export function toPrismaJson(value: object): Prisma.InputJsonValue {
  // Prisma's recursive JSON input type requires a string index signature,
  // which application interfaces do not have. JSON round-tripping validates
  // and normalizes the persisted value before handing it to Prisma.
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
