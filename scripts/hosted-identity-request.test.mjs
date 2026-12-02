import test from 'node:test'
import assert from 'node:assert/strict'
import { postHostedIdentity } from '../src/features/catalogue/pages/hosted-identity-request.ts'

test('registration sends one POST and returns success', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (...args) => {
    calls.push(args)
    return Response.json({ success: true })
  })
  assert.deepEqual(await postHostedIdentity('http://onboarding', '/register', { clientId: 'app' }), { success: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'http://onboarding/register')
  assert.equal(calls[0][1].method, 'POST')
  assert.deepEqual(JSON.parse(calls[0][1].body), { clientId: 'app' })
})

test('server errors preserve the original failure without replaying registration', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return Response.json({ detail: 'Original registration failure' }, { status: 502 })
  })
  await assert.rejects(postHostedIdentity('http://onboarding', '/register', {}), /Original registration failure/)
  assert.equal(calls, 1)
})

test('a lost response never causes a second POST after the user may have been saved', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    throw new TypeError('Failed to fetch')
  })
  await assert.rejects(postHostedIdentity('http://onboarding', '/register', {}), /Failed to fetch/)
  assert.equal(calls, 1)
})
