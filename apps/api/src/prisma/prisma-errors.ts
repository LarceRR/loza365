export function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const value = error as {
    code?: string;
    meta?: { code?: string };
  };
  return (
    value.code === 'P2002' ||
    value.code === '23505' ||
    (value.code === 'P2010' && value.meta?.code === '23505')
  );
}
