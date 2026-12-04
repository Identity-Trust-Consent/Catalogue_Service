import test from 'node:test'
import assert from 'node:assert/strict'

import { hostedPost } from '../src/features/catalogue/pages/hosted-identity-request.mjs'

test('explains when the running onboarding service does not have the login OTP endpoint', async () => {
  const fetcher = async () => ({ ok: false, status: 404, json: async () => ({ error: 'Not Found' }) })
  await assert.rejects(hostedPost(['http://localhost:8081'], '/api/v1/onboarding/identity/login/email-otp/request', {}, undefined, fetcher), /Restart onboarding-and-identity-service/)
})

test('does not repeat a login OTP request after a lost response', async () => {
  let calls = 0
  const fetcher = async () => { calls++; throw new Error('network error') }
  await assert.rejects(hostedPost(['http://localhost:8080', 'http://localhost:8081'], '/api/v1/onboarding/identity/login/email-otp/request', {}, undefined, fetcher), /OTP response was not received/)
  assert.equal(calls, 1)
})
const urls = ['http://gateway', 'http://onboarding']
const path = '/api/v1/onboarding/identity/register'
const body = { clientId: 'app_test' }

test('a server error is reported without posting the registration a second time', async () => {
  const calls = []
  const fetcher = async url => { calls.push(url); return new Response(JSON.stringify({ message: 'Database unavailable' }), { status: 500 }) }
  await assert.rejects(hostedPost(urls, path, body, urls[0], fetcher), /Database unavailable/)
  assert.equal(calls.length, 1)
})

test('a lost registration response is not retried and the result is reported as unknown', async () => {
  const calls = []
  const fetcher = async url => { calls.push(url); throw new TypeError('Network error') }
  await assert.rejects(hostedPost(urls, path, body, urls[0], fetcher), /account may have been created/)
  assert.equal(calls.length, 1)
})

test('a successful registration returns the successful result', async () => {
  const fetcher = async () => new Response(JSON.stringify({ success: true }), { status: 200 })
  const result = await hostedPost(urls, path, body, urls[0], fetcher)
  assert.equal(result.success, true)
  assert.equal(result.requestBaseUrl, urls[0])
})

test('an actual duplicate response is preserved', async () => {
  const fetcher = async () => new Response(JSON.stringify({ message: 'Username is already registered.' }), { status: 409 })
  await assert.rejects(hostedPost(urls, path, body, urls[0], fetcher), /Username is already registered/)

})
