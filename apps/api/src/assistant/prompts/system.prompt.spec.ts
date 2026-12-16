import { buildSystemPrompt } from './system.prompt.js';

describe('buildSystemPrompt', () => {
  it('includes the environment date and the conversation-continuity rules', () => {
    const fixedNow = '2026-12-16T12:00:00+03:00';

    const prompt = buildSystemPrompt(fixedNow);

    expect(prompt).toContain(`Дата стенда: ${fixedNow}.`);
    expect(prompt).toContain('не начинай ответ с «Здравствуйте», «Привет» и других приветствий');
    expect(prompt).toContain('используй этот ответ и продолжай без повторного вопроса');
    expect(prompt).toContain('ОБЯЗАТЕЛЬНОЕ ПРАВИЛО ДЛЯ ВОПРОСОВ КЛИЕНТУ');
  });
});
