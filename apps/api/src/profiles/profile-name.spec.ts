import { resolveProfileNameChange } from './profile-name.js';

describe('resolveProfileNameChange', () => {
  it('updates only the given name and preserves surname and patronymic', () => {
    expect(resolveProfileNameChange('Орлова Мария Петровна', {
      scope: 'given_name',
      givenName: 'Анжелика',
    })).toEqual({
      status: 'resolved',
      fullName: 'Орлова Анжелика Петровна',
    });
  });

  it('preserves the surname when no patronymic is stored', () => {
    expect(resolveProfileNameChange('Орлова Мария', {
      scope: 'given_name',
      givenName: 'Анжелика',
    })).toEqual({
      status: 'resolved',
      fullName: 'Орлова Анжелика',
    });
  });

  it('uses the entire supplied value for an explicitly selected full-name change', () => {
    expect(resolveProfileNameChange('Орлова Мария Петровна', {
      scope: 'full_name',
      fullName: 'Соколова Анжелика Игоревна',
    })).toEqual({
      status: 'resolved',
      fullName: 'Соколова Анжелика Игоревна',
    });
  });

  it('does not infer an operation from an ambiguous current profile value', () => {
    for (const currentName of ['', 'Мария', 'Орлова Мария Петровна Сергеевна']) {
      expect(resolveProfileNameChange(currentName, {
        scope: 'given_name',
        givenName: 'Анжелика',
      })).toEqual({
        status: 'rejected',
        reason: 'PROFILE_NAME_UNRECOGNIZED',
      });
    }
  });

  it('rejects invalid values and multi-part input for the given-name operation', () => {
    expect(resolveProfileNameChange('Орлова Мария Петровна', {
      scope: 'given_name',
      givenName: 'Анжелика Владимировна',
    })).toEqual({
      status: 'rejected',
      reason: 'INVALID_NAME',
    });
    expect(resolveProfileNameChange('Орлова Мария Петровна', {
      scope: 'given_name',
      givenName: 'Анжелика2',
    })).toEqual({
      status: 'rejected',
      reason: 'INVALID_NAME',
    });
  });
});
