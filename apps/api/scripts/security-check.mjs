#!/usr/bin/env node

const baseUrl = new URL(
  process.env.SECURITY_CHECK_BASE_URL ?? 'http://127.0.0.1:3001',
);
const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

if (process.argv.includes('--help')) {
  console.log('Usage: node apps/api/scripts/security-check.mjs');
  console.log('Optional: SECURITY_CHECK_BASE_URL=http://127.0.0.1:3001');
  process.exit(0);
}

if (
  !['http:', 'https:'].includes(baseUrl.protocol) ||
  !loopbackHosts.has(baseUrl.hostname)
) {
  throw new Error('Security checks are restricted to a loopback API URL.');
}

const passed = [];
const cookies = [];

async function request(path, { method = 'GET', cookie, body, headers = {} } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, headers: response.headers, text, json };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
  passed.push(message);
}

function expectStatus(response, expected, message) {
  assert(
    response.status === expected,
    `${message} (expected ${expected}, got ${response.status})`,
  );
}

function cookieFrom(response) {
  const value = response.headers.get('set-cookie');
  if (!value) throw new Error('Login response did not set a session cookie.');
  return value.split(';')[0];
}

let clientCookie;
let managerCookie;
try {
  expectStatus(
    await request('/chat/conversation'),
    401,
    'Chat requires authentication',
  );
  expectStatus(
    await request('/chat/messages'),
    401,
    'Message polling requires authentication',
  );

  const profileResponse = await request('/auth/test-profiles');
  expectStatus(profileResponse, 200, 'Development test profiles are available');
  const profiles = Array.isArray(profileResponse.json)
    ? profileResponse.json
    : [];
  const client = profiles.find(({ role }) => role === 'CLIENT');
  const manager = profiles.find(({ role }) => role === 'MANAGER');
  const foreignClient = profiles.find(
    ({ role, id }) =>
      role === 'CLIENT' && id !== client?.id && (id === 'U5' || id === 'U6'),
  );
  assert(
    Boolean(client && manager && foreignClient),
    'Client, manager, and a second demo client profile are available',
  );

  const clientLogin = await request('/auth/fake-login', {
    method: 'POST',
    body: { profileId: client.id },
  });
  expectStatus(clientLogin, 201, 'Client demo login succeeds');
  clientCookie = cookieFrom(clientLogin);
  cookies.push(clientCookie);
  const setCookie = clientLogin.headers.get('set-cookie').toLowerCase();
  assert(
    setCookie.includes('httponly') && setCookie.includes('samesite=lax'),
    'Session cookie is HttpOnly and SameSite=Lax',
  );

  const conversation = await request('/chat/conversation', {
    cookie: clientCookie,
  });
  expectStatus(
    conversation,
    200,
    'Authenticated client can load their conversation',
  );
  assert(
    conversation.json &&
      !Object.hasOwn(conversation.json, 'profileId') &&
      !Object.hasOwn(conversation.json, 'assignedManagerId'),
    'Conversation response does not expose internal profile or assignment fields',
  );

  const foreignLogin = await request('/auth/fake-login', {
    method: 'POST',
    body: { profileId: foreignClient.id },
  });
  expectStatus(foreignLogin, 201, 'Second demo client login succeeds');
  const foreignCookie = cookieFrom(foreignLogin);
  cookies.push(foreignCookie);
  const foreignConversation = await request('/chat/conversation', {
    cookie: foreignCookie,
  });
  expectStatus(
    foreignConversation,
    200,
    'Second demo client can load their conversation',
  );
  const foreignMessageId = foreignConversation.json?.messages?.at(-1)?.id;
  assert(
    typeof foreignMessageId === 'string',
    'Second demo client has a persisted message for the cursor isolation check',
  );
  expectStatus(
    await request(
      `/chat/messages?after=${encodeURIComponent(foreignMessageId)}`,
      {
        cookie: clientCookie,
      },
    ),
    404,
    "A valid message cursor from another customer's conversation is rejected",
  );
  const spoofedIdentity = await request('/chat/messages', {
    method: 'POST',
    cookie: clientCookie,
    body: { text: 'проверка', clientMessageId: '00000000-0000-4000-8000-000000000011', profileId: manager.id },
  });
  expectStatus(
    spoofedIdentity,
    400,
    'Chat rejects caller-supplied identity fields',
  );
  assert(
    !/stack|select .* from|prisma/i.test(spoofedIdentity.text),
    'Validation errors do not expose stack or database details',
  );
  expectStatus(
    await request('/chat/messages', {
      method: 'POST',
      cookie: clientCookie,
      body: { text: 'missing idempotency key' },
    }),
    400,
    'Chat requires a UUID idempotency key for each message',
  );

  expectStatus(
    await request('/chat/messages', {
      method: 'POST',
      cookie: clientCookie,
      body: { text: 'x'.repeat(2_001), clientMessageId: '00000000-0000-4000-8000-000000000012' },
    }),
    400,
    'Chat rejects oversized messages before invoking the model',
  );

  const managerLogin = await request('/auth/fake-login', {
    method: 'POST',
    body: { profileId: manager.id },
  });
  expectStatus(managerLogin, 201, 'Manager demo login succeeds');
  managerCookie = cookieFrom(managerLogin);
  cookies.push(managerCookie);
  expectStatus(
    await request('/chat/conversation', { cookie: managerCookie }),
    403,
    'Manager accounts cannot access the customer chat endpoint',
  );

  const unknownActionId = '00000000-0000-4000-8000-000000000001';
  for (const operation of ['confirm', 'cancel']) {
    const actionPath = '/actions/' + unknownActionId + '/' + operation;
    expectStatus(
      await request(actionPath, { method: 'POST' }),
      401,
      'Change ' + operation + ' requires authentication',
    );
    expectStatus(
      await request(actionPath, { method: 'POST', cookie: clientCookie }),
      404,
      'Unknown change action is not disclosed to a signed-in client (' + operation + ')',
    );
    expectStatus(
      await request(actionPath, { method: 'POST', cookie: managerCookie }),
      403,
      'Manager role cannot ' + operation + ' customer change actions',
    );
  }
  expectStatus(
    await request('/actions/not-a-uuid/confirm', {
      method: 'POST',
      cookie: clientCookie,
    }),
    400,
    'Change action IDs must be UUIDs',
  );

  expectStatus(
    await request('/actions/' + unknownActionId + '/confirm', {
      method: 'POST',
      cookie: clientCookie,
      headers: { Origin: 'https://attacker.example' },
    }),
    403,
    'Cookie-authenticated state changes reject a foreign Origin',
  );
  expectStatus(
    await request('/chat/messages', {
      method: 'POST',
      cookie: clientCookie,
      body: { text: 'csrf-check' },
      headers: { Origin: 'https://attacker.example' },
    }),
    403,
    'Chat mutations reject cross-origin requests before processing content',
  );
  console.log(`Security checks passed: ${passed.length}`);
  for (const check of passed) console.log(`PASS ${check}`);
} catch (error) {
  console.error(
    `Security check failed: ${error instanceof Error ? error.message : 'unknown error'}`,
  );
  process.exitCode = 1;
} finally {
  for (const cookie of cookies) {
    try {
      await request('/auth/logout', { method: 'POST', cookie });
    } catch {
      // Session expiry remains bounded if the local API stops during cleanup.
    }
  }
}
