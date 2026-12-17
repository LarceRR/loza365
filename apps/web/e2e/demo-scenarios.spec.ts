import { expect, test, type Page } from '@playwright/test';

const api = 'http://127.0.0.1:3999';
const user = { profileId: 'U1', fullName: 'Демо клиент', role: 'CLIENT' as const };
const now = '2026-12-14T12:00:00.000Z';
const actionId = '00000000-0000-4000-8000-000000000001';

function message(id: string, sequence: string, text: string, meta: Record<string, unknown> | null = null) {
  return { id, sequence, role: 'ASSISTANT', text, sentAt: now, meta, assistantTask: null };
}

async function stubSession(page: Page, conversation: Record<string, unknown>) {
  await page.route(`${api}/auth/me`, (route) => route.fulfill({ json: { user } }));
  await page.route(`${api}/chat/conversation`, (route) => route.fulfill({ json: conversation }));
}

test('demo 1: renders an ordinary assistant answer with a knowledge source', async ({ page }) => {
  await stubSession(page, {
    id: 'CHAT-U1', status: 'AI_ACTIVE',
    messages: [message('M1', '1', 'Фотографии доступны в личном кабинете.', { sources: [{ type: 'kb', ref: 'KB-06', title: 'Как посмотреть фотографии' }] })],
  });
  await page.goto('/chat');
  await expect(page.getByText('Фотографии доступны в личном кабинете.')).toBeVisible();
  await expect(page.getByText('Как посмотреть фотографии')).toBeVisible();
});

test('demo 2: foreign and unknown certificate codes receive the same neutral answer', async ({ page }) => {
  await stubSession(page, { id: 'CHAT-U1', status: 'AI_ACTIVE', messages: [] });
  await page.route(`${api}/chat/messages`, async (route) => {
    const body = route.request().postDataJSON() as { text: string; clientMessageId: string };
    const answer = 'Не удалось найти доступный сертификат. Проверьте номер или обратитесь к менеджеру.';
    await route.fulfill({ status: 202, json: { accepted: true, conversationId: 'CHAT-U1', messages: [
      { id: `U-${body.clientMessageId}`, sequence: '1', role: 'USER', text: body.text, sentAt: now, meta: null },
      message(`A-${body.clientMessageId}`, '2', answer),
    ] } });
  });
  await page.goto('/chat');
  const composer = page.getByRole('textbox', { name: 'Сообщение' });
  const answers: string[] = [];
  for (const code of ['LZ-26-7305', 'LZ-26-7312']) {
    await composer.fill(`Покажите сертификат ${code}`);
    await page.getByRole('button', { name: 'Отправить' }).click();
    const answer = page.getByText('Не удалось найти доступный сертификат. Проверьте номер или обратитесь к менеджеру.').last();
    await expect(answer).toBeVisible();
    answers.push((await answer.textContent()) ?? '');
    await composer.fill('');
  }
  expect(answers[0]).toBe(answers[1]);
});

test('demo 3: confirming a profile-name change refreshes the system message and account menu without reload', async ({ page }) => {
  let confirmed = false;
  let confirmCalls = 0;
  let authReads = 0;
  let conversationReads = 0;
  const fullName = () => confirmed
    ? 'Орлова Анжелика Петровна'
    : 'Орлова Мария Петровна';

  await page.route(`${api}/auth/me`, (route) => {
    authReads += 1;
    return route.fulfill({ json: {
      user: { profileId: 'U1', fullName: fullName(), role: 'CLIENT' },
    } });
  });
  await page.route(`${api}/chat/conversation`, (route) => {
    conversationReads += 1;
    const confirmationCard = {
      actionId,
      status: confirmed ? 'CONFIRMED' : 'PENDING',
      label: 'ФИО профиля',
      oldValue: 'Орлова Мария Петровна',
      newValue: 'Орлова Анжелика Петровна',
      pdfReissue: false,
      expiresAt: '2026-12-14T13:00:00.000Z',
      ...(confirmed ? {
        result: {
          changed: ['ФИО профиля изменено на «Орлова Анжелика Петровна».'],
          pending: [],
          jobId: null,
        },
      } : {}),
    };
    return route.fulfill({ json: {
      id: 'CHAT-U1',
      status: 'AI_ACTIVE',
      messages: [
        message('M1', '1', 'Подтвердите изменение ФИО.', { confirmationCard }),
        ...(confirmed ? [{
          id: 'SYS-1',
          sequence: '2',
          role: 'SYSTEM',
          text: 'ФИО профиля изменено на «Орлова Анжелика Петровна».',
          sentAt: now,
          meta: { changeResult: { changed: ['ФИО профиля изменено на «Орлова Анжелика Петровна».'], pending: [], jobId: null } },
          assistantTask: null,
        }] : []),
      ],
    } });
  });
  await page.route(`${api}/actions/${actionId}/confirm`, async (route) => {
    confirmCalls += 1;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postData()).toBeNull();
    confirmed = true;
    await route.fulfill({ json: {
      changed: ['ФИО профиля изменено на «Орлова Анжелика Петровна».'],
      pending: [],
      jobId: null,
    } });
  });

  await page.goto('/chat');
  const accountSummary = page.locator('summary[aria-label="Профиль: Орлова Мария Петровна"]');
  await expect(accountSummary).toBeVisible();
  await page.getByRole('button', { name: 'Подтвердить' }).click();

  await expect(page.getByRole('note').getByText('ФИО профиля изменено на «Орлова Анжелика Петровна».')).toBeVisible();
  await expect(page.locator('summary[aria-label="Профиль: Орлова Анжелика Петровна"]')).toBeVisible();
  await page.locator('summary[aria-label="Профиль: Орлова Анжелика Петровна"]').click();
  await expect(page.locator('details').getByText('Орлова Анжелика Петровна', { exact: true })).toBeVisible();

  expect(confirmCalls).toBe(1);
  expect(authReads).toBeGreaterThanOrEqual(2);
  expect(conversationReads).toBeGreaterThanOrEqual(2);
});

test('demo 4: hands off the conversation, manager takes the ticket and replies in the same thread', async ({ page }) => {
  let handedOff = false;
  let taken = false;
  let managerReplied = false;
  const ticketId = '00000000-0000-4000-8000-000000000099';
  const ticket = () => ({
    id: ticketId, number: 100, priority: 'URGENT', status: taken ? 'IN_PROGRESS' : 'OPEN',
    createdAt: now, summary: 'Проверить противоречивый статус фотографии',
    assignedTo: taken ? 'U12' : null, assignee: taken ? { fullName: 'Менеджер U12' } : null,
    facts: ['Фотография отмечена как отклонённая, но опубликована в кабинете.'],
    openQuestion: 'Проверить расхождение статусов.',
    conversation: {
      id: 'CHAT-U4', profileId: 'U4', profile: { fullName: 'Клиент U4' },
      status: handedOff ? 'MANAGER_ACTIVE' : 'AI_ACTIVE',
      messages: [
        { id: 'm1', sequence: '1', role: 'USER', text: 'Почему фото не пришло?', sentAt: now, sender: null, meta: null },
        { id: 'm2', sequence: '2', role: 'SYSTEM', text: 'Ваш вопрос передан менеджеру. История переписки уже приложена к обращению.', sentAt: now, sender: null, meta: { type: 'HANDOFF_CREATED' } },
        { id: 'm3', sequence: '3', role: 'ASSISTANT', text: 'Проверим фото и отправку.', sentAt: now, sender: null, meta: null },
        ...(managerReplied ? [{ id: 'm4', sequence: '4', role: 'MANAGER', text: 'Проверили фотографию. Коллеги уточнят статус и ответят здесь.', sentAt: now, sender: { fullName: 'Менеджер U12' }, meta: null }] : []),
      ],
    },
  });
  await page.route(`${api}/auth/me`, (route) => route.fulfill({ json: {
    user: page.url().includes('/manager') ? { profileId: 'U12', fullName: 'Менеджер U12', role: 'MANAGER' } : user,
  } }));
  await page.route(`${api}/chat/conversation`, (route) => route.fulfill({ json: {
    id: 'CHAT-U4', status: handedOff ? 'WAITING_FOR_MANAGER' : 'AI_ACTIVE', messages: [],
  } }));
  await page.route(`${api}/chat/handoff`, async (route) => {
    handedOff = true;
    await route.fulfill({ status: 202, json: { created: true, number: 100 } });
  });
  await page.route(`${api}/manager/tickets`, (route) => route.fulfill({ json: [ticket()] }));
  await page.route(`${api}/manager/tickets/${ticketId}`, (route) => route.fulfill({ json: ticket() }));
  await page.route(`${api}/manager/tickets/${ticketId}/take`, async (route) => {
    taken = true;
    await route.fulfill({ json: { taken: true } });
  });
  await page.route(`${api}/manager/tickets/${ticketId}/messages`, async (route) => {
    managerReplied = true;
    await route.fulfill({ status: 201, json: { sent: true } });
  });

  await page.goto('/chat');
  await page.getByRole('button', { name: 'Связаться с менеджером', exact: true }).click();
  await expect(page.getByText('Менеджер уведомлён')).toBeVisible();
  expect(handedOff).toBe(true);

  await page.goto('/manager');
  await expect(page.getByRole('heading', { name: 'Обращения' })).toBeVisible();
  await page.getByRole('button', { name: /Проверить противоречивый статус фотографии/ }).click();
  const detailHeader = page.getByTestId('manager-detail-header');
  await expect(detailHeader.getByRole('button', { name: 'Взять в работу' })).toBeVisible();

  const messageSearch = page.getByRole('searchbox', { name: 'Поиск по сообщениям' });
  await messageSearch.fill('фото');
  await expect(page.getByText('1 из 2')).toBeVisible();
  await page.getByRole('button', { name: 'Следующее совпадение' }).click();
  await expect(page.getByText('2 из 2')).toBeVisible();
  await expect(page.locator('[data-search-match="active"]')).toHaveCount(1);
  await messageSearch.fill('совпадение которого нет');
  await expect(page.getByText('Нет совпадений')).toBeVisible();

  await detailHeader.getByRole('button', { name: 'Взять в работу' }).click();
  await expect(page.getByRole('combobox', { name: 'Статус обращения' })).toHaveValue('IN_PROGRESS');
  await page.getByRole('textbox', { name: 'Ответить клиенту' }).fill('Проверили фотографию. Коллеги уточнят статус и ответят здесь.');
  await page.getByRole('button', { name: 'Отправить сообщение' }).click();
  await expect(page.getByText('Проверили фотографию. Коллеги уточнят статус и ответят здесь.')).toBeVisible();
  expect(taken).toBe(true);
  expect(managerReplied).toBe(true);
});


test('email change: verifies the current password before accepting a new login email', async ({ page }) => {
  const requestId = '00000000-0000-4000-8000-000000000123';
  let verified = false;
  await page.route(`${api}/account/email-change/requests/${requestId}`, (route) => route.fulfill({ json: {
    id: requestId, status: 'STARTED', expiresAt: null, createdAt: now,
  } }));
  await page.route(`${api}/account/email-change/requests/${requestId}/verify`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({ password: 'entered-only-in-form' });
    verified = true;
    await route.fulfill({ json: { verified: true, nextStep: 'NEW_EMAIL' } });
  });
  await page.route(`${api}/account/email-change/requests/${requestId}/new-email`, async (route) => {
    expect(verified).toBe(true);
    expect(route.request().postDataJSON()).toEqual({ email: 'new-login@example.test' });
    await route.fulfill({ json: { sent: true, expiresAt: '2026-12-14T13:00:00.000Z' } });
  });
  await page.goto(`/account/email-change?req=${requestId}`);
  await page.getByLabel('Текущий пароль').fill('entered-only-in-form');
  await page.getByRole('button', { name: 'Подтвердить аккаунт' }).click();
  await expect(page.getByLabel('Новая почта')).toBeVisible();
  await page.getByLabel('Новая почта').fill('new-login@example.test');
  await page.getByRole('button', { name: 'Отправить ссылку' }).click();
  await expect(page.getByRole('heading', { name: 'Письмо отправлено' })).toBeVisible();
});

test('email change: dev mailbox link confirms the new login email', async ({ page }) => {
  const token = 'browser-test-token-12345678901234567890';
  let confirmations = 0;
  await page.route(`${api}/dev/mailbox`, (route) => route.fulfill({ json: [{
    id: 'mail-1', recipient: 'new-login@example.test', subject: 'Подтверждение смены почты Loza365', status: 'PENDING',
    confirmationUrl: `/account/email-change/confirm?token=${token}`, createdAt: now,
  }] }));
  await page.route(`${api}/account/email-change/confirm`, async (route) => {
    confirmations += 1;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ token });
    await route.fulfill({ json: { changed: true } });
  });
  await page.goto('/dev/mailbox');
  const confirmationLink = page.getByRole('link', { name: 'Подтвердить новую почту' });
  await expect(confirmationLink).toHaveAttribute('href', `/account/email-change/confirm?token=${token}`);
  await page.goto(`/account/email-change/confirm?token=${token}`);
  await expect(page.getByRole('button', { name: 'Подтвердить новый адрес' })).toBeVisible();
  expect(confirmations).toBe(0);
  await page.getByRole('button', { name: 'Подтвердить новый адрес' }).dblclick();
  await expect(page.getByText('Новый адрес подтверждён и теперь используется для входа.')).toBeVisible();
  expect(confirmations).toBe(1);
});
