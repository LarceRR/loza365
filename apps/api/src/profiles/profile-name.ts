import { normalizePersonName } from '../common/person-name.js';

export type ProfileNameChange =
  | { scope: 'given_name'; givenName: string }
  | { scope: 'full_name'; fullName: string };

export type ProfileNameChangeResolution =
  | { status: 'resolved'; fullName: string }
  | { status: 'rejected'; reason: 'INVALID_NAME' | 'PROFILE_NAME_UNRECOGNIZED' };

export function resolveProfileNameChange(
  currentFullName: string,
  change: ProfileNameChange,
): ProfileNameChangeResolution {
  if (change.scope === 'full_name') {
    const fullName = normalizePersonName(change.fullName);
    return fullName
      ? { status: 'resolved', fullName }
      : { status: 'rejected', reason: 'INVALID_NAME' };
  }

  const givenName = normalizePersonName(change.givenName);
  if (!givenName || givenName.includes(' ')) {
    return { status: 'rejected', reason: 'INVALID_NAME' };
  }

  const currentName = normalizePersonName(currentFullName);
  if (!currentName) {
    return { status: 'rejected', reason: 'PROFILE_NAME_UNRECOGNIZED' };
  }

  // The persisted Russian full-name format is surname, given name, patronymic.
  const parts = currentName.split(' ');
  if (parts.length !== 2 && parts.length !== 3) {
    return { status: 'rejected', reason: 'PROFILE_NAME_UNRECOGNIZED' };
  }

  parts[1] = givenName;
  return { status: 'resolved', fullName: parts.join(' ') };
}
