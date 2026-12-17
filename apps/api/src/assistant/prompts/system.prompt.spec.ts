import { buildSystemPrompt } from './system.prompt.js';

describe('buildSystemPrompt', () => {
  it('builds a structured Russian support policy with the current test date', () => {
    const fixedNow = '2026-12-17T12:00:00+03:00';
    const prompt = buildSystemPrompt(fixedNow);

    expect(prompt).toContain('<identity>');
    expect(prompt).toContain('<source_of_truth>');
    expect(prompt).toContain('<privacy_and_access>');
    expect(prompt).toContain('<tool_workflow>');
    expect(prompt).toContain('<photos>');
    expect(prompt).toContain('<changes>');
    expect(prompt).toContain('<manager_handoff>');
    expect(prompt).toContain(`Дата и время тестового стенда: ${fixedNow}.`);
  });

  it('requires localized customer-facing values instead of internal codes', () => {
    const prompt = buildSystemPrompt('2026-12-17T12:00:00+03:00');

    expect(prompt).toContain('Не выводи названия внутренних ролей, статусов, полей');
    expect(prompt).toContain('Объясняй результат человеческими русскими словами');
    expect(prompt).toContain('Не показывай технические коды');
    expect(prompt).not.toContain('BUYER');
    expect(prompt).not.toContain('OWNER');
    expect(prompt).not.toContain('AWAITING_PAYMENT');
  });

  it('routes standalone Telegram connection questions to the account-level tool', () => {
    const prompt = buildSystemPrompt('2026-12-17T12:00:00+03:00');

    expect(prompt).toContain('подключён ли Telegram к аккаунту');
    expect(prompt).toContain('get_telegram_connection_status');
    expect(prompt).toContain('не выбирай его и не вызывай get_photo_diagnostics');
  });

  it('preserves session-based authorization and explicit confirmation requirements', () => {
    const prompt = buildSystemPrompt('2026-12-17T12:00:00+03:00');

    expect(prompt).toContain('определяется авторизованной сессией');
    expect(prompt).toContain('Если сертификат чужой или не существует');
    expect(prompt).toContain('Карточка предложения — это ещё не изменение');
    expect(prompt).toContain('Не говори, что данные изменены');
  });

  it('delegates profile-name intent classification to the model and requires clarification for incomplete names', () => {
    const prompt = buildSystemPrompt('2026-12-17T12:00:00+03:00');

    expect(prompt).toContain('Это решение принимает модель');
    expect(prompt).toContain('scope=given_name');
    expect(prompt).toContain('scope=full_name');
    expect(prompt).toContain('фамилию и отчество, но не назвал имя');
    expect(prompt).toContain('Не считай любое сочетание из двух слов полным ФИО');
  });

  it('uses questionnaires for real choices without forcing cards for free-text answers', () => {
    const prompt = buildSystemPrompt('2026-12-17T12:00:00+03:00');

    expect(prompt).toContain('Если вариантов нет и требуется свободный ответ клиента');
    expect(prompt).toContain('не создавай questionnaire');
    expect(prompt).toContain('Не повторяй карточку');
  });
});
