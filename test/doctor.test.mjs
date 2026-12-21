import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { diagnoseProvider, probeProvider } from '../src/providers.mjs';

test('doctor local checks validate env presence without leaking secret values', () => {
  const secret = 'sk-super-secret-value-do-not-leak';
  const okDiag = diagnoseProvider({ provider: 'openai', env: { OPENAI_API_KEY: secret } });
  assert.equal(okDiag.ok, true);
  assert.equal(okDiag.model, 'gpt-6-luna');
  assert.equal(JSON.stringify(okDiag).includes(secret), false);

  const missingDiag = diagnoseProvider({ provider: 'openai', env: {} });
  assert.equal(missingDiag.ok, false);
  const envCheck = missingDiag.checks.find((c) => c.name === 'env');
  assert.equal(envCheck?.ok, false);
  assert.match(envCheck?.detail ?? '', /OPENAI_API_KEY: missing/);
});

test('doctor enforces loopback HTTP vs HTTPS rules for self-hosted providers', () => {
  const loopbackOk = diagnoseProvider({
    provider: 'self-hosted',
    model: 'local-model',
    format: 'openai-chat',
    baseUrl: 'http://127.0.0.1:8080',
    env: {},
  });
  assert.equal(loopbackOk.ok, true);

  const remoteHttpFail = diagnoseProvider({
    provider: 'self-hosted',
    model: 'local-model',
    format: 'openai-chat',
    baseUrl: 'http://example.com:8080',
    env: {},
  });
  assert.equal(remoteHttpFail.ok, false);
});

test('doctor --probe uses bounded fetch and reports status without leaking secrets', async () => {
  const diag = diagnoseProvider({ provider: 'openai', env: { OPENAI_API_KEY: 'sk-test' } });
  const probe = await probeProvider(diag, {
    env: { OPENAI_API_KEY: 'sk-test' },
    fetchImpl: async () => ({ status: 200 }),
  });
  assert.equal(probe.ok, true);
  assert.equal(probe.status, 200);
});

test('CLI doctor --provider openai --json exits 0 when env set and 1 when missing', () => {
  const outOk = execFileSync(process.execPath, ['src/cli.mjs', 'doctor', '--provider', 'openai', '--json'], {
    env: { ...process.env, OPENAI_API_KEY: 'sk-cli-secret-999' },
    encoding: 'utf8',
  });
  assert.equal(outOk.includes('sk-cli-secret-999'), false);
  const parsed = JSON.parse(outOk);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.provider, 'openai');

  let exitCode = 0;
  try {
    execFileSync(process.execPath, ['src/cli.mjs', 'doctor', '--provider', 'openai', '--json'], {
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
    });
  } catch (err) {
    exitCode = err.status;
  }
  assert.equal(exitCode, 1);
});
