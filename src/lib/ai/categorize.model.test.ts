import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { categorizeBatch } from './categorize';

// Runs the real OpenAI provider against a stubbed fetch, so these check the request we
// actually send, not only the options we pass to the SDK.
const fetchMock = vi.fn<typeof fetch>();

const signalRow = { id: 'signal', name: 'Shell', plaidCategory: ['Travel', 'Gas Stations'], amount: 40 };
const modelRow = { id: 'model', name: 'Corner Store', plaidCategory: ['Shops'], amount: 12 };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const modelReply = (text: string) =>
  json({
    id: 'resp_1',
    created_at: 0,
    model: 'test',
    output: [
      {
        type: 'message',
        role: 'assistant',
        id: 'msg_1',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 1, output_tokens: 1 },
  });

describe('categorizeBatch model call', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends a deterministic, strict-schema request without SDK warnings', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fetchMock.mockResolvedValue(
      modelReply(JSON.stringify({ results: [{ id: 'model', reasoning: 'Shops leaf', category: 'Shopping' }] })),
    );

    const { assignments, modelFailure } = await categorizeBatch([modelRow], []);

    expect(modelFailure).toBeNull();
    expect(assignments.get('model')).toEqual({ category: 'Shopping', source: 'ai' });
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body).toMatchObject({
      model: 'gpt-6-luna',
      // The provider drops temperature at any other reasoning effort.
      temperature: 0,
      reasoning: { effort: 'none' },
      text: { format: { type: 'json_schema', strict: true } },
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the model is retired',
      () => json({ error: { message: 'model not found', type: 'invalid_request_error', code: 'model_not_found' } }, 404),
    ],
    ['the reply is not valid output', () => modelReply('not json')],
  ])('keeps the deterministic rows when %s', async (_case, reply) => {
    fetchMock.mockImplementation(async () => reply());

    const { assignments, modelFailure } = await categorizeBatch([signalRow, modelRow], []);

    expect([...assignments]).toEqual([['signal', { category: 'Car', source: 'signal' }]]);
    expect(modelFailure).toMatchObject({ ids: ['model'], error: expect.any(Error) });
  });
});
